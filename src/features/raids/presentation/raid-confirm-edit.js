const { MessageFlags } = require('discord.js');
const { pendingRaids } = require('../application/raid-draft-store');
const { applyDraftToRaid } = require('../application/raid-factory');
const { getOrLoadRuntime } = require('../application/raid-lifecycle');
const {
  getMassNotificationDelay,
  notifyRoleMembers,
  wantsMassNotification,
} = require('../application/raid-mass-notification');
const raidRegistry = require('../application/raid-registry');
const { resolveRaidRoles } = require('../application/raid-roles');
const { ensureThread } = require('../application/raid-thread-setup');
const { rescheduleRaidReminder } = require('../application/reminder-manager');
const { hasSameReminder } = require('../domain/raid-input');
const { canManageRaid, hasEnrollment } = require('../domain/raid-state');
const { getTotalCapacity } = require('../domain/weapon-overrides');
const { acknowledgeConfirmation, formatWarnings, safeInteractionUpdate } = require('./raid-confirm-helpers');
const { overviewFor } = require('./raid-draft-panels');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('raids');

const CUSTOM_ID_PREFIX = 'raid_confirm_edit-';
const CONFLICT = Object.freeze({ inactive: 'inactive', looters: 'looters', weapons: 'weapons' });

const finish = (interaction, content) => safeInteractionUpdate(interaction, {
  content,
  embeds: [],
  components: [],
});

const keepEditing = (interaction, draftId, content) => safeInteractionUpdate(interaction, {
  content,
  ...overviewFor(pendingRaids.get(draftId), draftId),
});

const haveWeaponsChanged = (draft) => JSON.stringify(draft.weaponOverrides) !== draft.originalWeaponOverrides;

const findConflict = (raid, draft) => {
  if (raid?.status !== 'active') return CONFLICT.inactive;
  if ((draft.looters || 0) < (raid.looters?.users || []).length) return CONFLICT.looters;
  if (haveWeaponsChanged(draft) && hasEnrollment(raid)) return CONFLICT.weapons;
  return null;
};

const CONFLICT_MESSAGES = {
  beforeSave: {
    inactive: () => 'El raid ya no está activo o dejó de existir.',
    looters: (count) => `⚠️ Hay ${count} looters inscritos; el máximo no puede ser menor.`,
    weapons: () => '🔒 Alguien se inscribió durante la edición. Los cambios de armas se restablecieron automáticamente; los demás datos se conservaron.',
  },
  whileSaving: {
    inactive: () => 'El raid dejó de estar activo durante la edición.',
    looters: (count) => `⚠️ Ahora hay ${count} looters inscritos; ajusta el máximo antes de guardar.`,
    weapons: () => '🔒 Alguien se inscribió mientras se guardaba. Los cambios de armas se restablecieron; los demás datos siguen listos.',
  },
};

const reportConflict = (interaction, { conflict, draft, draftId, raid, stage }) => {
  const looterCount = (raid?.looters?.users || []).length;
  const message = CONFLICT_MESSAGES[stage][conflict](looterCount);
  if (conflict === CONFLICT.inactive) {
    pendingRaids.delete(draftId);
    return finish(interaction, message);
  }
  if (conflict === CONFLICT.looters) draft.currentLooterCount = looterCount;
  if (conflict === CONFLICT.weapons) {
    draft.weaponOverrides = JSON.parse(draft.originalWeaponOverrides);
    draft.weaponsLocked = true;
  }
  return keepEditing(interaction, draftId, message);
};

const saveEdit = (raid, draft, roles) => raidRegistry.withRaidLock(draft.raidId, async () => {
  const conflict = findConflict(raid, draft);
  if (conflict) return { conflict };
  applyDraftToRaid(raid, draft, roles, { weaponsChanged: haveWeaponsChanged(draft) });
  await raidRegistry.saveRaid(draft.raidId);
  const rendered = await raidRegistry.renderAndEdit(draft.raidId);
  return { warnings: rendered ? [] : ['los datos se guardaron, pero el mensaje no pudo actualizarse todavía'] };
});

const scheduleReminder = (raid, reminderChanged) => {
  const scheduled = rescheduleRaidReminder(raid);
  return reminderChanged && raid.reminder && !scheduled
    ? ['el recordatorio quedó guardado, pero ya era demasiado tarde para programarlo']
    : [];
};

const updateThread = async (guild, raid, draft) => {
  if (draft.threadEnabled) return ensureThread(guild, raid);
  return raid.threadId
    ? ['el hilo existente se conservó; se elimina únicamente con su botón de confirmación']
    : [];
};

const findDraft = async (interaction, draftId) => {
  const draft = pendingRaids.get(draftId);
  if (draft?.mode !== 'edit') {
    await finish(interaction, '⏰ Esta sesión de edición ha expirado. Ejecuta `/raid edit` nuevamente.');
    return null;
  }
  if (draft.user?.id !== interaction.user.id) {
    await interaction.reply({ content: 'Solo quien inició la edición puede guardarla.', flags: MessageFlags.Ephemeral });
    return null;
  }
  return draft;
};

async function handleConfirmRaidEdit(interaction) {
  const draftId = interaction.customId.slice(CUSTOM_ID_PREFIX.length);
  const draft = await findDraft(interaction, draftId);
  if (!draft || !await acknowledgeConfirmation(interaction)) return;

  const { guild } = interaction;
  const runtime = await getOrLoadRuntime({ raidId: draft.raidId, guild });
  const raid = runtime?.raid;
  if (raid?.status === 'active' && !canManageRaid(raid, interaction.member)) {
    await keepEditing(interaction, draftId, 'Ya no tienes permiso para editar este raid.');
    return;
  }
  const conflict = findConflict(raid, draft);
  if (conflict) {
    await reportConflict(interaction, { conflict, draft, draftId, raid, stage: 'beforeSave' });
    return;
  }
  if (getTotalCapacity(draft.template, draft.weaponOverrides) <= 0) {
    await keepEditing(interaction, draftId, '⚠️ El raid debe conservar al menos un grupo o arma habilitada.');
    return;
  }

  const roles = resolveRaidRoles(guild, draft);
  const sendsMassNotification = wantsMassNotification(draft, roles.notify);
  const delay = sendsMassNotification ? getMassNotificationDelay(guild.id, interaction.user.id) : 0;
  if (delay > 0) {
    await keepEditing(interaction, draftId, `⏳ Espera ${delay} minuto(s) antes de volver a enviar DMs masivos.`);
    return;
  }

  const reminderChanged = !hasSameReminder(raid, draft.finalReminder, draft.eventTimestamp);
  let result;
  try {
    result = await saveEdit(raid, draft, roles);
  } catch (error) {
    logger.error(`No se pudo confirmar la edición del raid #${draft.raidId}:`, error);
    raidRegistry.unregister(draft.raidId);
    await keepEditing(interaction, draftId, '❌ No se pudo completar la actualización. La sesión sigue abierta para comprobar los datos y reintentar.');
    return;
  }
  if (result.conflict) {
    await reportConflict(interaction, { conflict: result.conflict, draft, draftId, raid, stage: 'whileSaving' });
    return;
  }

  const warnings = [
    ...result.warnings,
    ...scheduleReminder(raid, reminderChanged),
    ...await updateThread(guild, raid, draft),
    ...roles.warnings,
  ];
  pendingRaids.delete(draftId);
  await finish(interaction, `✅ Raid **#${draft.raidId}** actualizado correctamente.${formatWarnings(warnings)}`);
  if (sendsMassNotification) void notifyRoleMembers({ guild, raid, roleIds: roles.notify, author: interaction.user });
}

module.exports = { handleConfirmRaidEdit };
