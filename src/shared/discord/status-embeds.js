const { EmbedBuilder, MessageFlags } = require('discord.js');
const { brandAuthor, brandFooter, buildSupportFields } = require('../../config/brand');
const { logDiscordError } = require('../logging');

const UNKNOWN_INTERACTION = 10062;
const ALREADY_ACKNOWLEDGED = 40060;

const createStatusEmbed = ({ icon, color, label }) => (title, description, fields = []) => new EmbedBuilder()
  .setTitle(`${icon} ${title}`)
  .setDescription(description)
  .setColor(color)
  .setAuthor(brandAuthor())
  .setFooter(brandFooter(label))
  .setTimestamp()
  .addFields(...fields, ...buildSupportFields());

const createErrorEmbed = createStatusEmbed({ icon: '❌', color: '#FF0000', label: 'Error' });
const createWarningEmbed = createStatusEmbed({ icon: '⚠️', color: '#FFA500', label: 'Aviso' });
const createInfoEmbed = createStatusEmbed({ icon: 'ℹ️', color: '#00BFFF', label: 'Información' });
const createSuccessEmbed = createStatusEmbed({ icon: '✅', color: '#00FF00', label: 'Éxito' });

const isExpiredInteractionError = (error) => (
  error?.code === UNKNOWN_INTERACTION || error?.code === ALREADY_ACKNOWLEDGED
);

const safeReply = async (interaction, options = {}) => {
  const { ephemeral, ...payload } = options;
  if (ephemeral) payload.flags = MessageFlags.Ephemeral;

  try {
    if (interaction.replied) return await interaction.followUp(payload);
    if (interaction.deferred) {
      const { flags, ...editPayload } = payload;
      return await interaction.editReply(editPayload);
    }
    return await interaction.reply(payload);
  } catch (error) {
    logDiscordError('safeReply failed', error);
    return undefined;
  }
};

module.exports = {
  createErrorEmbed,
  createWarningEmbed,
  createInfoEmbed,
  createSuccessEmbed,
  isExpiredInteractionError,
  safeReply,
};
