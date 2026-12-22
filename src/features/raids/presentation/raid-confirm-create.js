const { MessageFlags } = require('discord.js');
const { createMassNotificationEmbed } = require('../rendering/raid-embeds');
const { buildRaidMessagePayload } = require('../rendering/raid-message');
const {
  emptyOverrides,
  toDisabledWeapons,
  getTotalCapacity,
} = require('../domain/weapon-overrides');
const { buildRoleMentionBatches } = require('../../../shared/discord/role-mentions');
const { logDiscordError } = require('../../../shared/logging');
const raidState = require('../domain/raid-state');
const raidRegistry = require('../application/raid-registry');
const {
  createRaidThread,
  syncRaidThread,
  describeThreadFailure,
} = require('../application/raid-thread');
const {
  consumeNotificationPermit,
  enqueueDmBatch,
  formatRetryAfter,
} = require('../../../shared/discord/notification-limiter');
const { pendingRaids } = require('../application/raid-draft-store');
const { safeInteractionUpdate, resolveMentionableRoles } = require('./raid-confirm-helpers');
const { overviewFor } = require('./raid-draft-panels');
const { generateRaidId } = require('../domain/raid-id');
const RaidEvent = require('../infrastructure/raid-event.model');
const { rescheduleRaidReminder } = require('../application/reminder-manager');

async function handleConfirmRaidCreate(interaction) {
  const originalId = interaction.customId.substring('raid_confirm_create-'.length);
  const pending = pendingRaids.get(originalId);

  if (!pending) {
    await safeInteractionUpdate(interaction, {
      content: '⏰ Esta sesión de creación ha expirado (15 min). Ejecuta `/raid create` nuevamente.',
      components: [],
    });
    return;
  }

  if (pending.user?.id && interaction.user.id !== pending.user.id) {
    await interaction.reply({
      content: 'Solo quien inició la creación puede publicar este raid.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (!interaction.deferred && !interaction.replied && typeof interaction.deferUpdate === 'function') {
    try {
      await interaction.deferUpdate();
    } catch (error) {
      logDiscordError('handleConfirmRaidCreate: no se pudo reconocer la confirmación', error);
      return;
    }
  }

  const {
    templateName, template, eventTimestamp, title, color, image, description,
    finalReminder, finalNotificationRoles, finalJoinRoles, excludedRoleIds, voiceVisibilityRoleId, shouldSendMassDm, looters, threadEnabled, guildId, user,
  } = pending;

  const weaponOverrides = pending.weaponOverrides || emptyOverrides();

  if (getTotalCapacity(template, weaponOverrides) <= 0) {
    await safeInteractionUpdate(interaction, {
      content: '⚠️ No puedes publicar el raid: todas las armas están deshabilitadas. ' +
        'Habilita al menos un grupo o arma antes de confirmar.',
      ...overviewFor(pending, originalId),
    });
    return;
  }

  const channel = interaction.guild.channels.cache.get(pending.activityChannelId)
    || await interaction.guild.channels.fetch(pending.activityChannelId).catch(() => null);
  if (!channel || typeof channel.send !== 'function') {
    await safeInteractionUpdate(interaction, {
      content: '❌ No se puede publicar el raid en este canal. Vuelve a ejecutar `/raid create` en un canal de texto donde el bot pueda escribir.',
      components: [],
    });
    return;
  }

  const { valid: mentionRoles, missing: missingRoles } = resolveMentionableRoles(
    interaction.guild,
    finalNotificationRoles
  );
  const { valid: joinRoles, missing: missingJoinRoles } = resolveMentionableRoles(
    interaction.guild,
    finalJoinRoles
  );
  const { valid: excludedRoles, missing: missingExcludedRoles } = resolveMentionableRoles(
    interaction.guild,
    excludedRoleIds
  );

  if (missingRoles.length > 0) {
    console.warn(
      `[WARN] handleConfirmRaidCreate: ${missingRoles.length} rol(es) ya no existen en el servidor, se publica sin mencionarlos: ${missingRoles.join(', ')}`
    );
  }
  if (missingJoinRoles.length > 0) {
    console.warn(
      `[WARN] handleConfirmRaidCreate: ${missingJoinRoles.length} rol(es) de inscripción ya no existen y se omitieron: ${missingJoinRoles.join(', ')}`
    );
  }
  if (missingExcludedRoles.length > 0) {
    console.warn(
      `[WARN] handleConfirmRaidCreate: ${missingExcludedRoles.length} rol(es) excluidos ya no existen y se omitieron: ${missingExcludedRoles.join(', ')}`
    );
  }

  if (shouldSendMassDm && mentionRoles.length > 0) {
    const permit = consumeNotificationPermit(guildId, user.id);
    if (!permit.ok) {
      await safeInteractionUpdate(interaction, {
        content: `⏳ Las notificaciones masivas están en espera para evitar abuso. Inténtalo de nuevo en ${formatRetryAfter(permit.retryAfterMs)} minuto(s).`,
        components: [],
      });
      return;
    }
  }

  pendingRaids.delete(originalId);

  const raidId = generateRaidId();
  const disabledWeaponValues = toDisabledWeapons(weaponOverrides);

  const initialState = raidState.buildInitialState({
    template,
    weaponOverrides,
    lootersMax: looters || 0,
    leaderId: user.id,
  });

  const raidDoc = new RaidEvent({
    eventId: raidId,
    guildId,
    channelId: channel.id,
    templateName,
    title: title || template.title,
    description: description || template.description,
    time: pending.time,
    eventTimestamp,
    color: color || null,
    image: image || null,
    reminder: finalReminder || null,
    rolesToNotify: mentionRoles,
    rolesToJoin: joinRoles,
    excludedRoleIds: excludedRoles,
    voiceVisibilityRoleId: voiceVisibilityRoleId || null,
    voiceCategoryId: pending.voiceCategoryId || null,
    leaderId: user.id,
    threadEnabled: !!threadEnabled,
    threadId: null,
    stateVersion: 2,
    groups: initialState.groups,
    slots: initialState.slots,
    waitlist: [],
    cannotGo: [],
    looters: initialState.looters,
    fullNotificationSent: false,
    disabledWeapons: disabledWeaponValues,
    weaponOverrides,
    status: 'active',
  });

  raidRegistry.register({ raidId, raid: raidDoc, message: null, templateName });

  const contenidoBase = buildRaidMessagePayload(raidDoc);
  const mentionBatches = buildRoleMentionBatches(mentionRoles);
  const firstMentionBatch = mentionBatches[0];
  let pendingMentionBatches = mentionBatches.slice(1);

  let raidMessage;
  let failedMentionBatches = 0;

  try {
    raidMessage = await channel.send({
      ...contenidoBase,
      content: firstMentionBatch?.content,
      allowedMentions: firstMentionBatch ? { roles: firstMentionBatch.roleIds } : undefined,
    });
  } catch (publishError) {
    logDiscordError('handleConfirmRaidCreate: fallo publicando el raid con menciones', publishError);

    if (firstMentionBatch) {
      try {
        raidMessage = await channel.send(contenidoBase);
        pendingMentionBatches = mentionBatches;
      } catch (retryError) {
        logDiscordError('handleConfirmRaidCreate: fallo publicando el raid sin menciones', retryError);
      }
    }
  }

  if (!raidMessage) {
    raidRegistry.unregister(raidId);
    await safeInteractionUpdate(interaction, {
      content: '❌ No se pudo publicar el raid en este canal. Revisa que el bot tenga permiso para escribir y enviar embeds, y vuelve a intentarlo.',
      components: [],
    });
    return;
  }

  raidRegistry.setMessage(raidId, raidMessage);
  raidDoc.messageId = raidMessage.id;

  let avisoHilo = null;
  let createdThread = null;
  if (threadEnabled) {
    const threadResult = await createRaidThread({ channel, guild: interaction.guild, raid: raidDoc });
    if (threadResult.ok) {
      createdThread = threadResult.thread;
      raidDoc.threadId = createdThread.id;
      try {
        const syncResult = await syncRaidThread(interaction.guild, raidDoc);
        if (!syncResult.ok) avisoHilo = 'El hilo se creó, pero su acceso no pudo sincronizarse por completo.';
      } catch (error) {
        console.error(`[ERROR] create: no se pudo sincronizar el hilo del raid #${raidId}:`, error);
        avisoHilo = 'El hilo se creó, pero su acceso no pudo sincronizarse por completo.';
      }
    } else {
      avisoHilo = describeThreadFailure(threadResult);
    }
  }

  try {
    await raidRegistry.saveRaid(raidId);
    console.log(`[INFO] Raid #${raidId} guardado en DB (messageId: ${raidMessage.id})`);
  } catch (dbError) {
    console.error('[ERROR] handleConfirmRaidCreate: Error guardando raid en DB:', dbError);
    raidRegistry.unregister(raidId);
    if (createdThread) {
      try { await createdThread.delete(`Reversión: no se pudo guardar el raid #${raidId}`); } catch (deleteError) {
        logDiscordError('handleConfirmRaidCreate: no se pudo retirar el hilo tras fallar la persistencia', deleteError);
      }
    }
    try { await raidMessage.delete(); } catch (deleteError) {
      logDiscordError('handleConfirmRaidCreate: no se pudo retirar el mensaje tras fallar la persistencia', deleteError);
    }
    await safeInteractionUpdate(interaction, {
      content: '❌ No se pudo guardar el raid. No se publicó para evitar perder inscripciones; inténtalo de nuevo.',
      components: [],
    });
    return;
  }

  if (createdThread) {
    try {
      const rendered = await raidRegistry.renderAndEdit(raidId);
      if (!rendered) throw new Error('Discord no actualizó el mensaje');
    } catch (error) {
      console.error(`[ERROR] create: no se pudo mostrar el hilo en el raid #${raidId}:`, error);
      avisoHilo = avisoHilo
        ? `${avisoHilo} El mensaje todavía no pudo mostrar el enlace.`
        : 'El hilo se creó, pero el mensaje todavía no pudo mostrar el enlace.';
    }
  }

  for (const batch of pendingMentionBatches) {
    try {
      await channel.send({
        content: batch.content,
        allowedMentions: { roles: batch.roleIds },
      });
    } catch (mentionError) {
      failedMentionBatches++;
      logDiscordError('handleConfirmRaidCreate: fallo enviando una tanda de menciones', mentionError);
    }
  }

  const avisos = [];
  if (avisoHilo) {
    avisos.push(avisoHilo);
  }
  if (disabledWeaponValues.length > 0) {
    avisos.push(`${disabledWeaponValues.length} arma(s)/grupo(s) deshabilitados`);
  }
  if (failedMentionBatches > 0) {
    avisos.push(`${failedMentionBatches} tanda(s) de menciones no se pudieron enviar`);
  }
  if (missingRoles.length > 0) {
    avisos.push(`${missingRoles.length} rol(es) ya no existen y no se mencionaron`);
  }
  if (missingJoinRoles.length > 0) {
    avisos.push(`${missingJoinRoles.length} rol(es) de inscripción ya no existen y se omitieron`);
  }

  await safeInteractionUpdate(interaction, {
    content: `✅ Raid **#${raidId}** publicado correctamente.${avisos.length > 0 ? ` (${avisos.join('; ')})` : ''}`,
    components: [],
  });

  if (finalReminder) {
    try {
      rescheduleRaidReminder(raidDoc);
    } catch (reminderError) {
      console.error('[ERROR] handleConfirmRaidCreate: Error configurando recordatorio:', reminderError);
    }
  }

  if (shouldSendMassDm && mentionRoles.length > 0 && raidMessage) {
    enqueueDmBatch(guildId, async () => {
      try {
        const members = await interaction.guild.members.fetch();
        const targetMembers = members.filter(member =>
          mentionRoles.some(roleId => member.roles.cache.has(roleId))
        );
        const activityTitle = title || template.title;
        const discordTimestamp = `<t:${eventTimestamp}:F>`;
        const messageUrl = `https://discord.com/channels/${interaction.guild.id}/${channel.id}/${raidMessage.id}`;
        const massNotification = createMassNotificationEmbed(
          activityTitle,
          interaction.guild.name,
          discordTimestamp,
          user.toString(),
          messageUrl
        );
        for (const member of targetMembers.values()) {
          try {
            await member.send({ embeds: massNotification.embeds, components: massNotification.components });
          } catch { }
          await new Promise((r) => setTimeout(r, 250));
        }
        console.log(`[INFO] Notificación enviada a ${targetMembers.size} miembros`);
      } catch (e) {
        console.error('[ERROR] handleConfirmRaidCreate: Error enviando notificaciones:', e);
      }
    });
  }
}

module.exports = { handleConfirmRaidCreate };
