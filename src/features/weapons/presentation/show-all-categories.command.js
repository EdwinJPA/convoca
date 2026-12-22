const { InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const { createErrorEmbed, createInfoEmbed, safeReply } = require('../../../shared/discord/status-embeds');
const { createLogger } = require('../../../shared/logger');
const { getWeaponCategories } = require('../application/weapon-service');

const logger = createLogger('weapons');

const buildEmbed = async () => {
  const categories = await getWeaponCategories();
  const names = categories.map(({ displayName, key }) => `• ${displayName} (${key})`).join('\n');
  return createInfoEmbed('Categorías de armas', names || 'El catálogo está vacío.', [
    { name: 'Total', value: String(categories.length), inline: true },
  ]);
};

const execute = async (interaction) => {
  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await safeReply(interaction, { embeds: [await buildEmbed()] });
  } catch (error) {
    logger.error('Error en /show_all_categories:', error);
    await safeReply(interaction, {
      embeds: [createErrorEmbed('Error del sistema', 'No se pudieron consultar las categorías. Inténtalo de nuevo.')],
      flags: MessageFlags.Ephemeral,
    });
  }
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('show_all_categories')
    .setDescription('Lista todas las categorías de armas')
    .setContexts(InteractionContextType.Guild),
  execute,
};
