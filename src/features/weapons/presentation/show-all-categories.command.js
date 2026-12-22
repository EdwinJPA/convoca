const { SlashCommandBuilder, MessageFlags, InteractionContextType } = require("discord.js");
const { getWeaponCategories } = require("../application/weapon-service");
const { createInfoEmbed, createErrorEmbed, safeReply } = require("../../../shared/discord/status-embeds");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("show_all_categories")
    .setContexts(InteractionContextType.Guild)
    .setDescription("Lista todas las categorías de armas"),

  async execute(interaction) {
    try {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });


      const categories = await getWeaponCategories();

      let embed;
      if (categories.length === 0) {
        embed = createInfoEmbed(
          "Categorías de Armas",
          "No hay categorías de armas disponibles.",
          [{
            name: "Solución",
            value: "Usa el CLI para cargar las armas y categorías primero.",
            inline: false
          }]
        );
      } else {
        const categoryList = categories.map(cat =>
          `• ${cat.displayName} (${cat.key})`
        ).join('\n');

        embed = createInfoEmbed(
          "Categorías de Armas",
          `**Categorías disponibles:**\n\n${categoryList}`,
          [{
            name: "Total de Categorías",
            value: categories.length.toString(),
            inline: true
          }]
        );
      }

      await safeReply(interaction, { embeds: [embed], flags: MessageFlags.Ephemeral });
    } catch (error) {
      console.error('[ERROR] Error en comando show_all_categories:', error);
      const errorEmbed = createErrorEmbed(
        "Error del Sistema",
        "Hubo un error ejecutando el comando de categorías.",
        [{
          name: "Solución",
          value: "Intenta ejecutar el comando de nuevo. Si el problema persiste, contacta al soporte.",
          inline: false
        }]
      );

      await safeReply(interaction, {
        embeds: [errorEmbed],
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
