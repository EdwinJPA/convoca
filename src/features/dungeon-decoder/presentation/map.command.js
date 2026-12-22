const { EmbedBuilder, InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const { brandFooter } = require('../../../config/brand');
const { chestEmojis, colorMap } = require('../domain/dungeon-config');
const { decode, isValidHexData } = require('../domain/dungeon-decoder');

const MAX_INPUT_LENGTH = 6000;
const MAX_BOSS_EMBEDS = 4;
const DEFAULT_COLOR = '#FFFFFF';
const DEFAULT_EMOJI = '📦';

const countChests = (bosses) => {
  const totals = new Map();
  for (const { color } of bosses) {
    if (color) totals.set(color, (totals.get(color) ?? 0) + 1);
  }
  return totals;
};

const buildSummaryEmbed = (bosses) => {
  const chests = [...countChests(bosses)]
    .map(([color, total]) => `${chestEmojis[color] || DEFAULT_EMOJI} **${color}**: ${total}`)
    .join('\n');
  const route = bosses.map(({ name, layer }, index) => `**${index + 1}.** ${name} (Capa ${layer})`).join('\n');
  return new EmbedBuilder()
    .setTitle('🗺️ Mapa de mazmorra')
    .setDescription(`Se encontraron **${bosses.length}** jefe(s).`)
    .setColor('#00D166')
    .addFields(
      { name: '📊 Cofres', value: chests || 'Sin información de cofres' },
      { name: '🧭 Orden de jefes', value: route.slice(0, 1024) },
    )
    .setFooter(brandFooter('Mapa de mazmorra'));
};

const buildBossEmbed = ({ name, color, layer }, index) => new EmbedBuilder()
  .setTitle(`${chestEmojis[color] || DEFAULT_EMOJI} ${name}`)
  .setColor(colorMap[color] || DEFAULT_COLOR)
  .addFields(
    { name: 'Cofre', value: color || 'Desconocido', inline: true },
    { name: 'Posición', value: `#${index + 1}`, inline: true },
    { name: 'Capa', value: String(layer), inline: true },
  );

const replyPrivately = (interaction, content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

const execute = async (interaction) => {
  const encoded = interaction.options.getString('datos', true);
  if (!isValidHexData(encoded)) {
    return replyPrivately(interaction, '❌ Los datos no son válidos. Pega el contenido hexadecimal completo del mapa.');
  }
  const bosses = decode(encoded);
  if (bosses.length === 0) return replyPrivately(interaction, '🔍 No se encontraron jefes en esos datos.');
  return interaction.reply({
    embeds: [buildSummaryEmbed(bosses), ...bosses.slice(0, MAX_BOSS_EMBEDS).map(buildBossEmbed)],
  });
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('mapa')
    .setDescription('Interpreta los datos hexadecimales de un mapa de mazmorra avaloniana')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((option) => option
      .setName('datos')
      .setDescription('Contenido hexadecimal del mapa')
      .setRequired(true)
      .setMaxLength(MAX_INPUT_LENGTH)),
  execute,
};
