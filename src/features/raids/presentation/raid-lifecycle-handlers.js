const { cancelReminder } = require('../application/reminder-manager');
const { MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const raidState = require('../domain/raid-state');
const raidRegistry = require('../application/raid-registry');
const { sendRaidStartNotice } = require('../application/raid-start-notice');
const { createRaidVoiceChannel, discardRaidVoiceChannel } = require('../application/raid-voice');
const { getOrLoadRuntime, finishRaid } = require('../application/raid-lifecycle');
const { replyGone, replyClosed, ephemeralReply } = require('./raid-replies');
const { attendancePanelPayload } = require('./raid-attendance-handlers');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('raids');

async function handleFinish(interaction, raidId) {
  const runtime = await getOrLoadRuntime({ raidId, messageId: interaction.message?.id, guild: interaction.guild });
  if (!runtime) return replyGone(interaction);
  if (runtime.raid.status === 'closed') return replyClosed(interaction);
  if (!raidState.canManageRaid(runtime.raid, interaction.member)) {
    return ephemeralReply(interaction, 'Solo el líder del raid o un administrador puede finalizarlo.');
  }

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`raid:finishok:${runtime.raidId}`).setLabel('Sí, finalizar').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`raid:finishno:${runtime.raidId}`).setLabel('Cancelar').setStyle(ButtonStyle.Secondary)
  );
  await ephemeralReply(interaction, {
    content: `⚠️ ¿Seguro que quieres finalizar el raid **#${runtime.raidId}**? Esto bloqueará el mensaje: nadie podrá unirse, cambiar de arma ni salir después.`,
    components: [row],
  });
}

async function handleFinishConfirm(interaction, raidId) {
  const runtime = await getOrLoadRuntime({ raidId, messageId: null, guild: interaction.guild });
  if (!runtime) return interaction.update({ content: 'No se encontró el evento correspondiente.', components: [] });
  if (!raidState.canManageRaid(runtime.raid, interaction.member)) {
    return interaction.update({ content: 'Solo el líder del raid o un administrador puede finalizarlo.', components: [] });
  }

  const result = await finishRaid(raidId, interaction.user.id, interaction.guild);
  if (!result.ok) {
    const msg = result.reason === 'already_closed' ? '🔒 Este evento ya estaba finalizado.' : 'No se pudo finalizar el raid.';
    return interaction.update({ content: msg, components: [] });
  }

  const panel = attendancePanelPayload(runtime);
  if (!panel) {
    return interaction.update({ content: `🔒 Raid **#${raidId}** finalizado correctamente.`, components: [] });
  }
  await interaction.update({
    content: `🔒 Raid **#${raidId}** finalizado.\n\n${panel.content}`,
    components: panel.components,
  });
}

async function handleFinishCancel(interaction) {
  await interaction.update({ content: 'Cancelado: el raid sigue activo.', components: [] });
}

async function handleStartEvent(interaction, raidId) {
  const runtime = await getOrLoadRuntime({ raidId, messageId: interaction.message?.id, guild: interaction.guild });
  if (!runtime) return replyGone(interaction);
  if (runtime.raid.status !== 'active') return replyClosed(interaction);
  if (!raidState.canManageRaid(runtime.raid, interaction.member)) {
    return ephemeralReply(interaction, 'Solo el líder del raid o un administrador puede iniciar el evento.');
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  let result;
  try {
    result = await raidRegistry.withRaidLock(runtime.raidId, async () => {
      if (runtime.raid.status !== 'active') {
        return { ok: false, reason: 'registrations_closed' };
      }
      const previousChannelId = runtime.raid.voiceChannelId || null;
      const previousStatus = runtime.raid.status;
      const previousStartedBy = runtime.raid.startedBy;
      const previousStartedAt = runtime.raid.startedAt;
      const previousClosedBy = runtime.raid.closedBy;
      const previousClosedAt = runtime.raid.closedAt;
      const created = await createRaidVoiceChannel({
        guild: interaction.guild,
        raid: runtime.raid,
        actorId: interaction.user.id,
      });
      if (!created.ok) {
        if (previousChannelId && !runtime.raid.voiceChannelId) {
          await raidRegistry.saveRaid(runtime.raidId);
          await raidRegistry.renderAndEdit(runtime.raidId);
        }
        return created;
      }

      runtime.raid.voiceChannelId = created.channel.id;
      runtime.raid.status = 'closed';
      runtime.raid.startedBy = interaction.user.id;
      runtime.raid.startedAt = new Date();
      runtime.raid.closedBy = interaction.user.id;
      runtime.raid.closedAt = runtime.raid.startedAt;
      try {
        await raidRegistry.saveRaid(runtime.raidId);
      } catch (error) {
        runtime.raid.voiceChannelId = previousChannelId;
        runtime.raid.status = previousStatus;
        runtime.raid.startedBy = previousStartedBy;
        runtime.raid.startedAt = previousStartedAt;
        runtime.raid.closedBy = previousClosedBy;
        runtime.raid.closedAt = previousClosedAt;
        if (created.reason === 'created') await discardRaidVoiceChannel(created.channel);
        throw error;
      }
      try {
        cancelReminder(runtime.raidId);
      } catch (error) {
        logger.warn('handleStartEvent: error cancelando recordatorio:', error?.message);
      }
      await raidRegistry.renderAndEdit(runtime.raidId);
      return created;
    });
  } catch (error) {
    logger.error(`No se pudo iniciar el canal del raid #${runtime.raidId}:`, error);
    return interaction.editReply({ content: '❌ Discord o la base de datos rechazaron la creación del canal. Inténtalo de nuevo.' });
  }

  const messages = {
    source_channel_gone: 'El canal donde se publicó el raid ya no existe. No se puede crear allí la sala de voz.',
    voice_category_gone: 'La categoría configurada para la sala de voz ya no existe. Selecciona otra al crear el raid.',
    missing_permissions: 'El bot necesita Ver canal, Conectar, Gestionar canales y Mover miembros en el destino de la sala de voz.',
    no_participants: 'No hay líder ni participantes del raid que sigan dentro del servidor.',
    registrations_closed: 'Las inscripciones ya están cerradas; el evento no se volverá a iniciar.',
  };
  if (!result.ok) return interaction.editReply({ content: `❌ ${messages[result.reason] || 'No se pudo crear el canal del evento.'}` });
  let noticeFailed = false;
  if (result.reason === 'created') {
    try {
      await sendRaidStartNotice(interaction.channel, runtime.raidId, result.channel.id, result.allowedIds);
    } catch (error) {
      noticeFailed = true;
      logger.warn(`No se pudo etiquetar a los inscritos del raid #${runtime.raidId}:`, error?.message);
    }
  }
  const panel = attendancePanelPayload(runtime);
  const startSummary =
    `✅ Evento iniciado en ${result.channel}. El raid quedó finalizado, las inscripciones se cerraron y se ` +
    `congelaron los permisos para **${result.allowedCount}** miembro(s).`;
  const reply = await interaction.editReply({
    content: `${startSummary}${noticeFailed ? ' No pude enviar las menciones; revisa mi permiso para escribir en este canal.' : ''}${ 
      panel ? `\n\n${panel.content}` : '\n\nNo hay participantes para registrar asistencia.'}`,
    components: panel?.components || [],
  });
  raidRegistry.unregister(runtime.raidId);
  return reply;
}

module.exports = { handleStartEvent, handleFinish, handleFinishConfirm, handleFinishCancel };
