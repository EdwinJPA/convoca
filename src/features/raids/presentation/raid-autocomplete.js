const { buildRolesAutocompleteChoices } = require('../../../shared/discord/role-mentions');
const { getTemplateNames } = require('../../templates/application/template-service');

async function autocomplete(interaction) {
  let subcommand;
  try { subcommand = interaction.options.getSubcommand(); } catch { subcommand = null; }
  if (subcommand !== 'create' && subcommand !== 'edit') return;

  const focusedOption = interaction.options.getFocused(true);

  if (focusedOption.name === 'roles_to_notify' || focusedOption.name === 'roles_to_join' || focusedOption.name === 'excluded_roles') {
    try {
      const choices = buildRolesAutocompleteChoices(focusedOption.value, interaction.guild);
      if (!interaction.responded && !interaction.deferred && !interaction.replied) {
        await interaction.respond(choices);
      }
    } catch (error) {
      console.error(`[ERROR] Error en autocomplete de ${focusedOption.name}:`, error.message);
      try {
        if (!interaction.responded && !interaction.deferred && !interaction.replied) {
          await interaction.respond([]);
        }
      } catch (responseError) {
        if (responseError.code !== 40060) {
          console.error('[WARN] Error respondiendo autocomplete:', responseError.code);
        }
      }
    }
    return;
  }

  if (subcommand !== 'create') return;

  if (focusedOption.name === 'template') {
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Autocomplete timeout')), 2500)
    );

    try {
      const guildId = interaction.guild.id;

      const templates = await Promise.race([
        getTemplateNames(guildId, focusedOption.value),
        timeoutPromise
      ]);

      const filtered = templates.slice(0, 25);

      if (!interaction.responded && !interaction.deferred && !interaction.replied) {
        await interaction.respond(
          filtered.map(template => ({
            name: template.name,
            value: template.name
          }))
        );
      }
    } catch (error) {
      console.error('[ERROR] Error en autocomplete:', error.message);

      try {
        if (!interaction.responded && !interaction.deferred && !interaction.replied) {
          await interaction.respond([]);
        }
      } catch (responseError) {
        if (responseError.code !== 40060) {
          console.error('[WARN] Error respondiendo autocomplete:', responseError.code);
        }
      }
    }
  }
}

module.exports = { autocomplete };
