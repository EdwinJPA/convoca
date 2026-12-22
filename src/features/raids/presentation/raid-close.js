const { MessageFlags } = require('discord.js');
const raidState = require('../domain/raid-state');
const { getOrLoadRuntime, finishRaid } = require('../application/raid-lifecycle');
const { attendancePanelPayload } = require('./raid-attendance-handlers');

async function executeCloseSubcommand(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const raidId = interaction.options.getString('raid_id').toUpperCase().trim();

  const runtime = await getOrLoadRuntime({ raidId, guild: interaction.guild });
  if (!runtime) {
    return interaction.editReply({ content: `No se encontró ningún raid activo con ID **${raidId}**.` });
  }
  if (!raidState.canManageRaid(runtime.raid, interaction.member)) {
    return interaction.editReply({ content: 'Solo el líder del raid puede cerrarlo.' });
  }

  const result = await finishRaid(raidId, interaction.user.id, interaction.guild);
  if (!result.ok) {
    return interaction.editReply({
      content: result.reason === 'already_closed'
        ? `🔒 El raid **#${raidId}** ya estaba finalizado.`
        : 'No se pudo cerrar el raid.',
    });
  }

  const panel = attendancePanelPayload(runtime);
  if (!panel) {
    return interaction.editReply({ content: `✅ Raid **#${raidId}** finalizado correctamente.` });
  }
  await interaction.editReply({
    content: `✅ Raid **#${raidId}** finalizado.\n\n${panel.content}`,
    components: panel.components,
  });
}

module.exports = { executeCloseSubcommand };
