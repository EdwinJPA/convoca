const { SlashCommandBuilder, EmbedBuilder, MessageFlags, InteractionContextType } = require('discord.js');
const { brandFooter, buildSupportFields } = require('../../../config/brand');
const { createErrorEmbed } = require('../../../shared/discord/status-embeds');
const { formatNumber } = require('../../../shared/format');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('economy');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('split')
    .setDescription('Calcula la división de botín entre jugadores')
    .setContexts(InteractionContextType.Guild)
    .addStringOption(option =>
      option
        .setName('motivo')
        .setDescription('Motivo de la división del botín')
        .setRequired(true)
        .setMaxLength(100)
    )
    .addIntegerOption(option =>
      option
        .setName('cantidad_total')
        .setDescription('Cantidad total de dinero a dividir')
        .setRequired(true)
        .setMinValue(1)
    )
    .addIntegerOption(option =>
      option
        .setName('jugadores')
        .setDescription('Número de jugadores entre los que dividir')
        .setRequired(true)
        .setMinValue(2)
        .setMaxValue(20)
    )
    .addNumberOption(option =>
      option
        .setName('tax')
        .setDescription('Porcentaje de impuesto a descontar (0-50%)')
        .setRequired(false)
        .setMinValue(0)
        .setMaxValue(50)
    ),

  async execute(interaction) {
    try {
      await interaction.deferReply();

      const reason = interaction.options.getString('motivo');
      const totalAmount = interaction.options.getInteger('cantidad_total');
      const players = interaction.options.getInteger('jugadores');
      const taxPercentage = interaction.options.getNumber('tax') || 0;

      const taxAmount = Math.floor(totalAmount * (taxPercentage / 100));
      const netAmount = totalAmount - taxAmount;

      const amountPerPlayer = Math.floor(netAmount / players);
      const remainder = netAmount % players;

      const resultEmbed = new EmbedBuilder()
        .setTitle("💰 División de Botín")
        .setDescription(`**Motivo:** ${reason}`)
        .setColor("#00FF00")
        .addFields([
          {
            name: "💵 Cantidad Total",
            value: `${formatNumber(totalAmount)} monedas`,
            inline: true
          },
          {
            name: "👥 Jugadores",
            value: `${players} jugadores`,
            inline: true
          },
          {
            name: "💰 Por Jugador",
            value: `${formatNumber(amountPerPlayer)} monedas`,
            inline: true
          }
        ])
        .setFooter(brandFooter('División'))
        .setTimestamp();

      if (taxPercentage > 0) {
        resultEmbed.addFields([
          {
            name: "🏛️ Impuesto",
            value: `${taxPercentage}% = ${formatNumber(taxAmount)} monedas`,
            inline: true
          },
          {
            name: "💸 Cantidad Neta",
            value: `${formatNumber(netAmount)} monedas`,
            inline: true
          },
          {
            name: "📊 Desglose",
            value: `Total: ${formatNumber(totalAmount)}\nImpuesto: -${formatNumber(taxAmount)}\nNeto: ${formatNumber(netAmount)}`,
            inline: false
          }
        ]);
      }

      if (remainder > 0) {
        resultEmbed.addFields([
          {
            name: "⚠️ Resto",
            value: `${remainder} monedas sobran (no se pueden dividir equitativamente)`,
            inline: false
          }
        ]);
      }

      resultEmbed.addFields(buildSupportFields());

      await interaction.editReply({
        embeds: [resultEmbed]
      });
    } catch (error) {
      logger.error('Error en comando split:', error);

      const errorEmbed = createErrorEmbed(
        "Error del Sistema",
        "Hubo un error ejecutando el comando de división de botín."
      );

      if (interaction.replied || interaction.deferred) {
        await interaction.editReply({
          embeds: [errorEmbed]
        });
      } else {
        await interaction.reply({
          embeds: [errorEmbed],
          flags: MessageFlags.Ephemeral
        });
      }
    }
  }
};
