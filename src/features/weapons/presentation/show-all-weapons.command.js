const { InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const { createErrorEmbed, createInfoEmbed, safeReply } = require('../../../shared/discord/status-embeds');
const { createLogger } = require('../../../shared/logger');
const { getAllWeapons, getWeaponCategories } = require('../application/weapon-service');

const logger = createLogger('weapons');

const WEAPONS_PER_CATEGORY = 10;
const MAX_CATEGORY_FIELDS = 21;

const buildCategoryField = ({ key, displayName }, weapons) => {
  const names = weapons.filter(({ category }) => category === key).map(({ name }) => `• ${name}`);
  const hidden = names.length - WEAPONS_PER_CATEGORY;
  const lines = names.slice(0, WEAPONS_PER_CATEGORY);
  if (hidden > 0) lines.push(`… y ${hidden} más`);
  return {
    name: `${displayName} (${names.length})`,
    value: lines.join('\n') || 'Sin armas',
    inline: true,
  };
};

const buildEmbed = async () => {
  const [weapons, categories] = await Promise.all([getAllWeapons(), getWeaponCategories()]);
  return createInfoEmbed('Armas disponibles', 'Armas del catálogo agrupadas por categoría.', [
    { name: 'Total de armas', value: String(weapons.length), inline: true },
    { name: 'Categorías', value: String(categories.length), inline: true },
    ...categories.slice(0, MAX_CATEGORY_FIELDS).map((category) => buildCategoryField(category, weapons)),
  ]);
};

const execute = async (interaction) => {
  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await safeReply(interaction, { embeds: [await buildEmbed()] });
  } catch (error) {
    logger.error('Error en /show_all_weapons:', error);
    await safeReply(interaction, {
      embeds: [createErrorEmbed('Error del sistema', 'No se pudieron consultar las armas. Inténtalo de nuevo.')],
      flags: MessageFlags.Ephemeral,
    });
  }
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('show_all_weapons')
    .setDescription('Lista todas las armas en la base de datos')
    .setContexts(InteractionContextType.Guild),
  execute,
};
