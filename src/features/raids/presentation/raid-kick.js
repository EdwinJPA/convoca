const { MessageFlags } = require('discord.js');
const raidState = require('../domain/raid-state');
const raidRegistry = require('../application/raid-registry');
const { getOrLoadRuntime } = require('../application/raid-lifecycle');
const { clearRaidVoiceReference } = require('../application/raid-voice-reference');
const { syncRaidVoiceChannel } = require('../application/raid-voice');
const { syncRaidThread } = require('../application/raid-thread');

async function executeKickSubcommand(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const raidId = interaction.options.getString('raid_id').toUpperCase().trim();
  const targetUser = interaction.options.getUser('usuario');

  const runtime = await getOrLoadRuntime({ raidId, guild: interaction.guild });
  if (!runtime) {
    return interaction.editReply({
      content: `No se encontró ningún raid con el ID **${raidId}**. Verifica el ID en el footer del embed del raid.`,
    });
  }
  if (runtime.raid.status !== 'active') {
    return interaction.editReply({ content: `🔒 Las inscripciones del raid **#${raidId}** ya están cerradas.` });
  }
  if (!raidState.canManageRaid(runtime.raid, interaction.member)) {
    return interaction.editReply({ content: 'Solo el líder del raid puede expulsar participantes.' });
  }

  let result;
  try {
    result = await raidRegistry.withRaidLock(raidId, async () => {
      if (runtime.raid.status !== 'active') return { closed: true };
      const kickResult = raidState.kickUser(runtime.raid, targetUser.id);
      if (!kickResult.wasInSlot && !kickResult.wasLooter) return kickResult;

      let promoted = [];
      if (kickResult.freedSlotIds.length > 0) {
        promoted = raidState.promoteFromWaitlist(runtime.raid, kickResult.freedSlotIds);
      }
      await raidRegistry.saveRaid(raidId);
      await raidRegistry.renderAndEdit(raidId);
      return { ...kickResult, promoted };
    });
  } catch (error) {
    console.error(`[ERROR] kick: no se pudo guardar el cambio del raid #${raidId}:`, error);
    raidRegistry.unregister(raidId);
    return interaction.editReply({ content: '❌ No se pudo guardar la expulsión. Inténtalo de nuevo.' });
  }

  if (result.closed) {
    return interaction.editReply({ content: `🔒 Las inscripciones del raid **#${raidId}** ya están cerradas.` });
  }
  if (!result.wasInSlot && !result.wasLooter) {
    return interaction.editReply({ content: `**${targetUser.username}** no está en este raid.` });
  }

  const promotedNote = result.promoted?.length > 0
    ? ` <@${result.promoted[0].userId}> ha sido promovido desde la lista de espera.`
    : '';
  await interaction.editReply({
    content: `✅ **${targetUser.username}** ha sido expulsado del raid **#${raidId}**.${promotedNote}`,
  });

  setImmediate(async () => {
    if (runtime.raid.threadId && runtime.raid.status === 'active') {
      try {
        await syncRaidThread(interaction.guild, runtime.raid);
      } catch (e) {
        console.log(`[INFO] kick: no se pudo sincronizar el hilo privado: ${e?.message}`);
      }
    }

    if (runtime.raid.voiceChannelId && runtime.raid.status === 'active') {
      try {
        const channelId = runtime.raid.voiceChannelId;
        const voiceResult = await syncRaidVoiceChannel(interaction.guild, runtime.raid);
        if (voiceResult.reason === 'gone') {
          await clearRaidVoiceReference({
            guildId: interaction.guild.id,
            raidId,
            channelId,
          });
        }
      } catch (e) {
        console.log(`[INFO] kick: no se pudo sincronizar el canal de voz: ${e?.message}`);
      }
    }

    try {
      await targetUser.send({ content: 'Has sido removido del raid por el líder.' });
    } catch (e) {
      console.log(`[INFO] kick: No se pudo enviar DM al expulsado: ${e.message}`);
    }

    for (const p of (result.promoted || [])) {
      try {
        const promotedMember = await interaction.guild.members.fetch(p.userId);
        await promotedMember.send({
          content: `✅ Se liberó un espacio en el raid y has sido movido automáticamente desde la lista de espera a **${p.weaponLabel}**. ¡Buena suerte!`,
        });
      } catch (e) {
        console.log(`[INFO] kick: No se pudo enviar DM al promovido: ${e.message}`);
      }
    }

    if ((result.promoted || []).length === 0 && result.wasInSlot && runtime.raid.leaderId) {
      try {
        const leader = await interaction.guild.members.fetch(runtime.raid.leaderId);
        await leader.send({
          content: `⚠️ **${targetUser.username}** ha sido expulsado del raid **#${raidId}** y se ha liberado un slot.`,
        });
      } catch (e) {
        console.log(`[INFO] kick: No se pudo enviar DM de notificación al líder: ${e.message}`);
      }
    }
  });
}

module.exports = { executeKickSubcommand };
