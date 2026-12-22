const {
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} = require('discord.js');
const { isAdmin, load } = require('./registration-setup-controller');
const { render } = require('./registration-setup-panels');

const data = new SlashCommandBuilder()
  .setName('setup-registro')
  .setDescription('Abre el panel privado de configuración de gremios de Albion')
  .setContexts(InteractionContextType.Guild)
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator);

const execute = async (interaction) => {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (!isAdmin(interaction)) return interaction.editReply('Solo un administrador puede configurar el registro.');
  return interaction.editReply(render(await load(interaction)));
};

module.exports = { data, execute };
