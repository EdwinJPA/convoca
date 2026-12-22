const { createErrorEmbed, safeReply } = require('../../../shared/discord/status-embeds');
const { evaluatePolicy, formatPolicyRequirement } = require('./permission-policy');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('permissions');

const ADMIN = ['admin'];
const MANAGERS = ['admin', 'authorizedRole'];

const COMMAND_POLICIES = {
  balance: ['balanceRole'],
  'balance ver': ['everyone'],
  mapa: ['everyone'],
  notify: MANAGERS,
  raid: MANAGERS,
  'registro-miembros': ADMIN,
  'registro-panel': ADMIN,
  setup: ADMIN,
  'setup-registro': ADMIN,
  'setup-utc': ADMIN,
  show_all_categories: MANAGERS,
  show_all_weapons: MANAGERS,
  split: MANAGERS,
  status: ADMIN,
  template: MANAGERS,
};

const hasPolicy = (commandName) => Object.hasOwn(COMMAND_POLICIES, commandName);

const getSubcommand = ({ options }) => {
  try {
    return options.getSubcommand();
  } catch {
    return null;
  }
};

const findPolicy = (interaction) => {
  const { commandName } = interaction;
  const specificName = `${commandName} ${getSubcommand(interaction)}`;
  return COMMAND_POLICIES[hasPolicy(specificName) ? specificName : commandName] ?? [];
};

const filterCommand = async (interaction) => {
  const policy = findPolicy(interaction);
  if (await evaluatePolicy(interaction, policy)) return true;
  const requirement = formatPolicyRequirement(policy) || 'Comando sin política de acceso';
  logger.info(`/${interaction.commandName} bloqueado para ${interaction.user.id}`);
  await safeReply(interaction, {
    embeds: [createErrorEmbed('Acceso Denegado', `Requiere: ${requirement}`)],
    ephemeral: true,
  });
  return false;
};

module.exports = { filterCommand, hasPolicy };
