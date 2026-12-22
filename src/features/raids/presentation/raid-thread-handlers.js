const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const raidState = require('../domain/raid-state');
const raidRegistry = require('../application/raid-registry');
const { deleteRaidThread } = require('../application/raid-thread');
const { getOrLoadRuntime } = require('../application/raid-lifecycle');
const { replyGone, ephemeralReply } = require('./raid-replies');

async function handleThreadDelete(interaction, raidId) {
  const runtime = await getOrLoadRuntime({ raidId, messageId: interaction.message?.id, guild: interaction.guild });
  if (!runtime) return replyGone(interaction);
  if (!raidState.canManageRaid(runtime.raid, interaction.member)) {
    return ephemeralReply(interaction, 'Solo el líder del raid o un administrador puede borrar el hilo privado.');
  }
  if (!runtime.raid.threadId) {
    return ephemeralReply(interaction, 'Este raid ya no tiene hilo privado.');
  }

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`raid:thdelok:${runtime.raidId}`).setLabel('Sí, borrar el hilo').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`raid:thdelno:${runtime.raidId}`).setLabel('Conservarlo').setStyle(ButtonStyle.Secondary)
  );
  await ephemeralReply(interaction, {
    content:
      `⚠️ ¿Seguro que quieres borrar el hilo privado del raid **#${runtime.raidId}**? ` +
      'Se perderá todo lo que se haya escrito ahí y no se puede deshacer.',
    components: [row],
  });
}

async function handleThreadDeleteConfirm(interaction, raidId) {
  const runtime = await getOrLoadRuntime({ raidId, messageId: null, guild: interaction.guild });
  if (!runtime) {
    return interaction.update({ content: 'No se encontró el evento correspondiente.', components: [] });
  }
  if (!raidState.canManageRaid(runtime.raid, interaction.member)) {
    return interaction.update({
      content: 'Solo el líder del raid o un administrador puede borrar el hilo privado.',
      components: [],
    });
  }

  const threadId = runtime.raid.threadId;
  if (!threadId) {
    return interaction.update({ content: 'Este raid ya no tiene hilo privado.', components: [] });
  }

  const result = await deleteRaidThread(interaction.guild, threadId, runtime.raidId);
  if (!result.ok) {
    return interaction.update({
      content:
        '❌ No se pudo borrar el hilo. Comprueba que el bot conserve el permiso ' +
        '«Gestionar hilos» en el canal e inténtalo de nuevo.',
      components: [],
    });
  }

  runtime.raid.threadId = null;
  await raidRegistry.saveRaid(runtime.raidId);
  await raidRegistry.renderAndEdit(runtime.raidId);

  await interaction.update({
    content: `🗑️ Hilo privado del raid **#${runtime.raidId}** borrado.`,
    components: [],
  });
}

async function handleThreadDeleteCancel(interaction) {
  await interaction.update({ content: 'El hilo privado se queda como está.', components: [] });
}

module.exports = { handleThreadDelete, handleThreadDeleteConfirm, handleThreadDeleteCancel };
