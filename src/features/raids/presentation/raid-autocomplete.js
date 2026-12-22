const { withTimeout } = require('../../../shared/async');
const { buildRolesAutocompleteChoices } = require('../../../shared/discord/role-mentions');
const { getTemplateNames } = require('../../templates/application/template-service');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('raids');

const SEARCH_TIMEOUT_MS = 2500;
const MAX_CHOICES = 25;
const ALREADY_ACKNOWLEDGED = 40060;
const ROLE_OPTIONS = new Set(['roles_to_notify', 'roles_to_join', 'excluded_roles']);
const COMPLETABLE_SUBCOMMANDS = new Set(['create', 'edit']);

const getSubcommand = (interaction) => {
  try {
    return interaction.options.getSubcommand();
  } catch {
    return null;
  }
};

const findRoles = async ({ value }, guild) => buildRolesAutocompleteChoices(value, guild);

const findTemplates = async ({ value }, guild) => {
  const templates = await withTimeout(
    getTemplateNames(guild.id, value),
    'La búsqueda de plantillas tardó demasiado.',
    SEARCH_TIMEOUT_MS,
  );
  return templates.slice(0, MAX_CHOICES).map(({ name }) => ({ name, value: name }));
};

const findChoiceProvider = (subcommand, optionName) => {
  if (ROLE_OPTIONS.has(optionName)) return findRoles;
  return subcommand === 'create' && optionName === 'template' ? findTemplates : null;
};

const respondOnce = async (interaction, choices) => {
  if (interaction.responded || interaction.deferred || interaction.replied) return;
  try {
    await interaction.respond(choices);
  } catch (error) {
    if (error.code !== ALREADY_ACKNOWLEDGED) {
      logger.warn('Error respondiendo autocomplete:', error.code);
    }
  }
};

async function autocomplete(interaction) {
  const subcommand = getSubcommand(interaction);
  if (!COMPLETABLE_SUBCOMMANDS.has(subcommand)) return;

  const option = interaction.options.getFocused(true);
  const findChoices = findChoiceProvider(subcommand, option.name);
  if (!findChoices) return;

  let choices = [];
  try {
    choices = await findChoices(option, interaction.guild);
  } catch (error) {
    logger.error(`Error en autocomplete de ${option.name}:`, error.message);
  }
  await respondOnce(interaction, choices);
}

module.exports = { autocomplete };
