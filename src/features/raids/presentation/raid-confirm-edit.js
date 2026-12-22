const { MessageFlags } = require('discord.js');
const { createMassNotificationEmbed } = require('../rendering/raid-embeds');
const { toDisabledWeapons, getTotalCapacity } = require('../domain/weapon-overrides');
const { logDiscordError } = require('../../../shared/logging');
const raidState = require('../domain/raid-state');
const raidRegistry = require('../application/raid-registry');
const { getOrLoadRuntime } = require('../application/raid-lifecycle');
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
const { rescheduleRaidReminder } = require('../application/reminder-manager');

async function handleConfirmRaidEdit(interaction) {
  const pendingId = interaction.customId.substring('raid_confirm_edit-'.length);
  const pending = pendingRaids.get(pendingId);
  if (!pending || pending.mode !== 'edit') {
    return safeInteractionUpdate(interaction, {
      content: '⏰ Esta sesión de edición ha expirado. Ejecuta `/raid edit` nuevamente.',
      embeds: [],
      components: [],
    });
  }
  if (pending.user?.id !== interaction.user.id) {
    await interaction.reply({ content: 'Solo quien inició la edición puede guardarla.', flags: MessageFlags.Ephemeral });
    return;
  }

  if (!interaction.deferred && !interaction.replied && typeof interaction.deferUpdate === 'function') {
    try {
      await interaction.deferUpdate();
    } catch (error) {
      logDiscordError('handleConfirmRaidEdit: no se pudo reconocer la confirmación', error);
      return;
    }
  }

  const runtime = await getOrLoadRuntime({ raidId: pending.raidId, guild: interaction.guild });
  if (!runtime || runtime.raid.status !== 'active') {
    pendingRaids.delete(pendingId);
    return safeInteractionUpdate(interaction, {
      content: 'El raid ya no está activo o dejó de existir.', embeds: [], components: [],
    });
  }
  if (!raidState.canManageRaid(runtime.raid, interaction.member)) {
    await safeInteractionUpdate(interaction, {
      content: 'Ya no tienes permiso para editar este raid.',
      ...overviewFor(pending, pendingId),
    });
    return;
  }

  const currentLooterCount = (runtime.raid.looters?.users || []).length;
  if ((pending.looters || 0) < currentLooterCount) {
    await safeInteractionUpdate(interaction, {
      content: `⚠️ Hay ${currentLooterCount} looters inscritos; el máximo no puede ser menor.`,
      ...overviewFor(pending, pendingId),
    });
    return;
  }

  const weaponConfigChanged = JSON.stringify(pending.weaponOverrides) !== pending.originalWeaponOverrides;
  const hasMembers = (runtime.raid.slots || []).some((slot) => (slot.users || []).length > 0)
    || (runtime.raid.waitlist || []).length > 0
    || (runtime.raid.cannotGo || []).length > 0
    || currentLooterCount > 0;
  if (weaponConfigChanged && hasMembers) {
    pending.weaponOverrides = JSON.parse(pending.originalWeaponOverrides);
    pending.weaponsLocked = true;
    await safeInteractionUpdate(interaction, {
      content: '🔒 Alguien se inscribió durante la edición. Los cambios de armas se restablecieron automáticamente; los demás datos se conservaron.',
      ...overviewFor(pending, pendingId),
    });
    return;
  }
  if (getTotalCapacity(pending.template, pending.weaponOverrides) <= 0) {
    await safeInteractionUpdate(interaction, {
      content: '⚠️ El raid debe conservar al menos un grupo o arma habilitada.',
      ...overviewFor(pending, pendingId),
    });
    return;
  }

  const { valid: roles, missing: missingRoles } = resolveMentionableRoles(
    interaction.guild,
    pending.finalNotificationRoles
  );
  const { valid: joinRoles, missing: missingJoinRoles } = resolveMentionableRoles(
    interaction.guild,
    pending.finalJoinRoles
  );
  const { valid: excludedRoles, missing: missingExcludedRoles } = resolveMentionableRoles(
    interaction.guild,
    pending.excludedRoleIds
  );

  if (pending.shouldSendMassDm && roles.length > 0) {
    const permit = consumeNotificationPermit(interaction.guild.id, interaction.user.id);
    if (!permit.ok) {
      await safeInteractionUpdate(interaction, {
        content: `⏳ Espera ${formatRetryAfter(permit.retryAfterMs)} minuto(s) antes de volver a enviar DMs masivos.`,
        ...overviewFor(pending, pendingId),
      });
      return;
    }
  }

  const warnings = [];
  let saveConflict = null;
  let messageRenderFailed = false;
  try {
    await raidRegistry.withRaidLock(pending.raidId, async () => {
      if (runtime.raid.status !== 'active') {
        saveConflict = 'inactive';
        return;
      }
      const lockedLooterCount = (runtime.raid.looters?.users || []).length;
      if ((pending.looters || 0) < lockedLooterCount) {
        pending.currentLooterCount = lockedLooterCount;
        saveConflict = 'looters';
        return;
      }
      const lockedHasMembers = (runtime.raid.slots || []).some((slot) => (slot.users || []).length > 0)
        || (runtime.raid.waitlist || []).length > 0
        || (runtime.raid.cannotGo || []).length > 0
        || lockedLooterCount > 0;
      if (weaponConfigChanged && lockedHasMembers) {
        saveConflict = 'weapons';
        return;
      }

      runtime.raid.title = pending.title || pending.template.title || runtime.raid.title;
      runtime.raid.description = pending.description ?? pending.template.description ?? '';
      runtime.raid.time = pending.time;
      runtime.raid.eventTimestamp = pending.eventTimestamp;
      runtime.raid.color = pending.color || null;
      runtime.raid.image = pending.image || null;
      runtime.raid.imageSpacerUrl = null;
      runtime.raid.reminder = pending.finalReminder || null;
      runtime.raid.rolesToNotify = roles;
      runtime.raid.rolesToJoin = joinRoles;
      runtime.raid.excludedRoleIds = excludedRoles;
      if (!runtime.raid.looters) runtime.raid.looters = { max: 0, users: [] };
      runtime.raid.looters.max = pending.looters || 0;

      if (weaponConfigChanged) {
        const rebuilt = raidState.buildInitialState({
          template: pending.template,
          weaponOverrides: pending.weaponOverrides,
          lootersMax: pending.looters || 0,
          leaderId: runtime.raid.leaderId,
        });
        runtime.raid.groups = rebuilt.groups;
        runtime.raid.slots = rebuilt.slots;
        runtime.raid.waitlist = rebuilt.waitlist;
        runtime.raid.cannotGo = rebuilt.cannotGo;
        runtime.raid.looters = rebuilt.looters;
        runtime.raid.fullNotificationSent = false;
        runtime.raid.disabledWeapons = toDisabledWeapons(pending.weaponOverrides);
        runtime.raid.weaponOverrides = pending.weaponOverrides;
      }

      runtime.raid.threadEnabled = Boolean(runtime.raid.threadId) || Boolean(pending.threadEnabled);
      await raidRegistry.saveRaid(pending.raidId);
      messageRenderFailed = !(await raidRegistry.renderAndEdit(pending.raidId));
    });
  } catch (error) {
    console.error(`[ERROR] edit: no se pudo confirmar la edición de #${pending.raidId}:`, error);
    raidRegistry.unregister(pending.raidId);
    await safeInteractionUpdate(interaction, {
      content: '❌ No se pudo completar la actualización. La sesión sigue abierta para comprobar los datos y reintentar.',
      ...overviewFor(pending, pendingId),
    });
    return;
  }

  if (saveConflict) {
    if (saveConflict === 'inactive') {
      pendingRaids.delete(pendingId);
      await safeInteractionUpdate(interaction, {
        content: 'El raid dejó de estar activo durante la edición.', embeds: [], components: [],
      });
      return;
    }
    if (saveConflict === 'weapons') {
      pending.weaponOverrides = JSON.parse(pending.originalWeaponOverrides);
      pending.weaponsLocked = true;
    }
    await safeInteractionUpdate(interaction, {
      content: saveConflict === 'looters'
        ? `⚠️ Ahora hay ${pending.currentLooterCount} looters inscritos; ajusta el máximo antes de guardar.`
        : '🔒 Alguien se inscribió mientras se guardaba. Los cambios de armas se restablecieron; los demás datos siguen listos.',
      ...overviewFor(pending, pendingId),
    });
    return;
  }

  if (messageRenderFailed) {
    warnings.push('los datos se guardaron, pero el mensaje no pudo actualizarse todavía');
  }

  const reminderTimeout = rescheduleRaidReminder(runtime.raid);
  if (runtime.raid.reminder && !reminderTimeout) {
    warnings.push('el recordatorio quedó guardado, pero ya era demasiado tarde para programarlo');
  }

  if (pending.threadEnabled) {
    try {
      await raidRegistry.withRaidLock(pending.raidId, async () => {
        if (runtime.raid.threadId) return;
        const raidChannel = await interaction.guild.channels.fetch(runtime.raid.channelId).catch(() => null);
        const threadResult = await createRaidThread({ channel: raidChannel, guild: interaction.guild, raid: runtime.raid });
        if (!threadResult.ok) {
          warnings.push(describeThreadFailure(threadResult));
          return;
        }

        const createdThread = threadResult.thread;
        runtime.raid.threadId = createdThread.id;
        runtime.raid.threadEnabled = true;
        try {
          await raidRegistry.saveRaid(pending.raidId);
        } catch (error) {
          runtime.raid.threadId = null;
          runtime.raid.threadEnabled = false;
          try {
            await createdThread.delete(`Reversión: no se pudo vincular al raid #${pending.raidId}`);
          } catch (deleteError) {
            logDiscordError(`edit: no se pudo revertir el hilo del raid #${pending.raidId}`, deleteError);
          }
          console.error(`[ERROR] edit: no se pudo guardar el hilo del raid #${pending.raidId}:`, error);
          warnings.push('no se pudo vincular el hilo privado; vuelve a editar el raid para reintentarlo');
          return;
        }

        try {
          const syncResult = await syncRaidThread(interaction.guild, runtime.raid);
          if (!syncResult.ok) warnings.push('el hilo se creó, pero su acceso no pudo sincronizarse por completo');
        } catch (error) {
          console.error(`[ERROR] edit: no se pudo sincronizar el hilo del raid #${pending.raidId}:`, error);
          warnings.push('el hilo se creó, pero su acceso no pudo sincronizarse por completo');
        }
        try {
          const rendered = await raidRegistry.renderAndEdit(pending.raidId);
          if (!rendered) throw new Error('Discord no actualizó el mensaje');
        } catch (error) {
          console.error(`[ERROR] edit: no se pudo mostrar el hilo en el raid #${pending.raidId}:`, error);
          warnings.push('el hilo se creó, pero el mensaje no pudo mostrarlo todavía');
        }
      });
    } catch (error) {
      console.error(`[ERROR] edit: fallo inesperado creando el hilo del raid #${pending.raidId}:`, error);
      warnings.push('no se pudo completar la creación del hilo privado');
    }
  } else if (!pending.threadEnabled && runtime.raid.threadId) {
    warnings.push('el hilo existente se conservó; se elimina únicamente con su botón de confirmación');
  }

  pendingRaids.delete(pendingId);
  if (missingRoles.length > 0) warnings.push(`${missingRoles.length} rol(es) ya no existen`);
  if (missingJoinRoles.length > 0) warnings.push(`${missingJoinRoles.length} rol(es) de inscripción ya no existen y se omitieron`);
  if (missingExcludedRoles.length > 0) warnings.push(`${missingExcludedRoles.length} rol(es) excluidos ya no existen y se omitieron`);
  await safeInteractionUpdate(interaction, {
    content: `✅ Raid **#${pending.raidId}** actualizado correctamente.${warnings.length ? ` (${warnings.join('; ')})` : ''}`,
    embeds: [],
    components: [],
  });

  if (pending.shouldSendMassDm && roles.length > 0) {
    enqueueDmBatch(interaction.guild.id, async () => {
      const members = await interaction.guild.members.fetch();
      const targets = members.filter((member) =>
        !member.user.bot && roles.some((roleId) => member.roles.cache.has(roleId))
      );
      const messageUrl = `https://discord.com/channels/${interaction.guild.id}/${runtime.raid.channelId}/${runtime.raid.messageId}`;
      const notification = createMassNotificationEmbed(
        runtime.raid.title,
        interaction.guild.name,
        `<t:${runtime.raid.eventTimestamp}:F>`,
        interaction.user.toString(),
        messageUrl
      );
      for (const member of targets.values()) {
        try { await member.send(notification); } catch { }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }).catch((error) => console.error('[ERROR] edit: fallo notificando roles:', error));
  }
}

module.exports = { handleConfirmRaidEdit };
