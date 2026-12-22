const { InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const { createErrorEmbed, createInfoEmbed, safeReply } = require('../../../shared/discord/status-embeds');
const { createLogger } = require('../../../shared/logger');
const { getTemplatesByServer } = require('../../templates/application/template-service');
const { getServer } = require('../application/server-service');

const logger = createLogger('servers');
const MAX_FIELD_LENGTH = 1024;

const truncate = (text) => (text.length > MAX_FIELD_LENGTH ? `${text.slice(0, MAX_FIELD_LENGTH - 1)}…` : text);

const inlineField = (name, value) => ({ name, value: String(value), inline: true });

const buildStatusEmbed = ({ client, guild, server, templates }) => {
  const embed = createInfoEmbed('Estado del bot', 'Información del servidor y de sus plantillas.', [
    inlineField('Servidor', guild.name),
    inlineField('ID', guild.id),
    inlineField('Registrado', server ? '✅ Sí' : '❌ No'),
    inlineField('Plantillas', templates.length),
    inlineField('Latencia', `${client.ws.ping} ms`),
    inlineField('Activo desde', `<t:${Math.floor((Date.now() - client.uptime) / 1000)}:R>`),
  ]);
  if (templates.length === 0) return embed;
  return embed.addFields({
    name: 'Plantillas disponibles',
    value: truncate(templates.map(({ title }) => title).join(', ')),
  });
};

const execute = async (interaction) => {
  const { client, guild } = interaction;
  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const [server, templates] = await Promise.all([getServer(guild.id), getTemplatesByServer(guild.id)]);
    await safeReply(interaction, { embeds: [buildStatusEmbed({ client, guild, server, templates })] });
  } catch (error) {
    logger.error('Error en /status:', error);
    await safeReply(interaction, {
      embeds: [createErrorEmbed('Error del sistema', 'No se pudo consultar el estado. Inténtalo de nuevo.')],
      flags: MessageFlags.Ephemeral,
    });
  }
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('status')
    .setDescription('Información de estado del servidor y templates')
    .setContexts(InteractionContextType.Guild),
  execute,
};
