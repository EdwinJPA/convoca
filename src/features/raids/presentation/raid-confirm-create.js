const { MessageFlags } = require('discord.js');
const { buildRoleMentionBatches } = require('../../../shared/discord/role-mentions');
const { logDiscordError } = require('../../../shared/logging');
const { pendingRaids } = require('../application/raid-draft-store');
const { createRaidFromDraft } = require('../application/raid-factory');
const {
  getMassNotificationDelay,
  notifyRoleMembers,
  wantsMassNotification,
} = require('../application/raid-mass-notification');
const raidRegistry = require('../application/raid-registry');
const { resolveRaidRoles } = require('../application/raid-roles');
const { attachThread, discardThread, showThreadLink } = require('../application/raid-thread-setup');
const { rescheduleRaidReminder } = require('../application/reminder-manager');
const { emptyOverrides, getTotalCapacity } = require('../domain/weapon-overrides');
const { buildRaidMessagePayload } = require('../rendering/raid-message');
const { acknowledgeConfirmation, formatWarnings, safeInteractionUpdate } = require('./raid-confirm-helpers');
const { overviewFor } = require('./raid-draft-panels');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('raids');

const CUSTOM_ID_PREFIX = 'raid_confirm_create-';

const finish = (interaction, content) => safeInteractionUpdate(interaction, { content, components: [] });

const findChannel = async (guild, channelId) => {
  const channel = guild.channels.cache.get(channelId)
    || await guild.channels.fetch(channelId).catch(() => null);
  return typeof channel?.send === 'function' ? channel : null;
};

const sendMentions = (channel, { content, roleIds }, payload = {}) => channel.send({
  ...payload,
  content,
  allowedMentions: { roles: roleIds },
});

const publishMessage = async (channel, raid, mentionBatches) => {
  const payload = buildRaidMessagePayload(raid);
  const [firstBatch, ...remainingBatches] = mentionBatches;
  if (firstBatch) {
    try {
      return { message: await sendMentions(channel, firstBatch, payload), pendingBatches: remainingBatches };
    } catch (error) {
      logDiscordError('raid create: fallo publicando con menciones', error);
    }
  }
  try {
    return { message: await channel.send(payload), pendingBatches: mentionBatches };
  } catch (error) {
    logDiscordError('raid create: fallo publicando sin menciones', error);
    return { message: null, pendingBatches: [] };
  }
};

const sendPendingMentions = async (channel, batches) => {
  let failed = 0;
  for (const batch of batches) {
    try {
      await sendMentions(channel, batch);
    } catch (error) {
      failed += 1;
      logDiscordError('raid create: fallo enviando una tanda de menciones', error);
    }
  }
  return failed > 0 ? [`${failed} tanda(s) de menciones no se pudieron enviar`] : [];
};

const saveOrRollback = async (raid, message, thread) => {
  try {
    await raidRegistry.saveRaid(raid.eventId);
    return true;
  } catch (error) {
    logger.error(`No se pudo guardar el raid #${raid.eventId}:`, error);
  }
  raidRegistry.unregister(raid.eventId);
  if (thread) await discardThread(thread, raid);
  try {
    await message.delete();
  } catch (error) {
    logDiscordError('raid create: no se pudo retirar el mensaje tras fallar la persistencia', error);
  }
  return false;
};

const publishRaid = async ({ interaction, channel, raid }) => {
  raidRegistry.register({ raidId: raid.eventId, raid, message: null, templateName: raid.templateName });
  const { message, pendingBatches } = await publishMessage(channel, raid, buildRoleMentionBatches(raid.rolesToNotify));
  if (!message) {
    raidRegistry.unregister(raid.eventId);
    return { error: '❌ No se pudo publicar el raid en este canal. Revisa que el bot tenga permiso para escribir y enviar embeds, y vuelve a intentarlo.' };
  }
  raidRegistry.setMessage(raid.eventId, message);
  raid.messageId = message.id;

  const { thread, warnings } = raid.threadEnabled
    ? await attachThread({ channel, guild: interaction.guild, raid })
    : { thread: null, warnings: [] };
  if (!await saveOrRollback(raid, message, thread)) {
    return { error: '❌ No se pudo guardar el raid. No se publicó para evitar perder inscripciones; inténtalo de nuevo.' };
  }
  if (thread) warnings.push(...await showThreadLink(raid));
  warnings.push(...await sendPendingMentions(channel, pendingBatches));
  return { warnings };
};

async function handleConfirmRaidCreate(interaction) {
  const draftId = interaction.customId.slice(CUSTOM_ID_PREFIX.length);
  const draft = pendingRaids.get(draftId);
  if (!draft) {
    await finish(interaction, '⏰ Esta sesión de creación ha expirado (15 min). Ejecuta `/raid create` nuevamente.');
    return;
  }
  if (draft.user?.id && interaction.user.id !== draft.user.id) {
    await interaction.reply({
      content: 'Solo quien inició la creación puede publicar este raid.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (!await acknowledgeConfirmation(interaction)) return;

  if (getTotalCapacity(draft.template, draft.weaponOverrides || emptyOverrides()) <= 0) {
    await safeInteractionUpdate(interaction, {
      content: '⚠️ No puedes publicar el raid: todas las armas están deshabilitadas. Habilita al menos un grupo o arma antes de confirmar.',
      ...overviewFor(draft, draftId),
    });
    return;
  }

  const { guild } = interaction;
  const channel = await findChannel(guild, draft.activityChannelId);
  if (!channel) {
    await finish(interaction, '❌ No se puede publicar el raid en este canal. Vuelve a ejecutar `/raid create` en un canal de texto donde el bot pueda escribir.');
    return;
  }

  const roles = resolveRaidRoles(guild, draft);
  const sendsMassNotification = wantsMassNotification(draft, roles.notify);
  const delay = sendsMassNotification ? getMassNotificationDelay(guild.id, draft.user.id) : 0;
  if (delay > 0) {
    await finish(interaction, `⏳ Las notificaciones masivas están en espera para evitar abuso. Inténtalo de nuevo en ${delay} minuto(s).`);
    return;
  }

  pendingRaids.delete(draftId);
  const raid = createRaidFromDraft(draft, roles, channel.id);
  const { error, warnings } = await publishRaid({ interaction, channel, raid });
  if (error) {
    await finish(interaction, error);
    return;
  }

  if (raid.disabledWeapons.length > 0) warnings.push(`${raid.disabledWeapons.length} arma(s)/grupo(s) deshabilitados`);
  warnings.push(...roles.warnings);
  await finish(interaction, `✅ Raid **#${raid.eventId}** publicado correctamente.${formatWarnings(warnings)}`);

  rescheduleRaidReminder(raid);
  if (sendsMassNotification) void notifyRoleMembers({ guild, raid, roleIds: roles.notify, author: draft.user });
}

module.exports = { handleConfirmRaidCreate };
