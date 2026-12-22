const { createErrorEmbed, safeReply } = require('../../../shared/discord/status-embeds');
const { evaluatePolicy, formatPolicyRequirement } = require('./permission-policy');

const permissionsConfig = {
  raid: [['admin', 'authorizedroles']],
  template: { default: [['admin', 'authorizedroles']] },
  setup: ['admin'],
  'setup-utc': ['admin'],
  'registro-miembros': ['admin'],
  'setup-registro': ['admin'],
  'registro-panel': ['admin'],
  balance: { default: ['balancerole'], subcommands: { ver: ['all'] } },
  status: ['admin'],
  split: [['admin', 'authorizedroles']],
  notify: [['admin', 'authorizedroles']],
  show_all_weapons: [['admin', 'authorizedroles']],
  show_all_categories: [['admin', 'authorizedroles']]
};

const hasPolicy = (commandName) => Object.hasOwn(permissionsConfig, commandName);

const filterCommand = async (interaction) => {
  let commandName = null;
  try {
    if (!interaction.isChatInputCommand()) {
      return true;
    }

    commandName = interaction.commandName;

    let policy = permissionsConfig[commandName];
    let subcommand = null;
    try { subcommand = interaction.options.getSubcommand(); } catch (_) {}

    if (policy && typeof policy === 'object' && !Array.isArray(policy)) {
      const { default: defaultPolicy, subcommands } = policy;
      policy = (subcommands && subcommands[subcommand]) || defaultPolicy;
    }

    if (!policy) {
      console.log(`[FILTER] Comando ${commandName} sin política definida, permitiendo ejecución`);
      return true;
    }

    const allowed = await evaluatePolicy(interaction, policy);
    if (!allowed) {
      const requirementText = formatPolicyRequirement(policy);
      const embed = createErrorEmbed('Acceso Denegado', `Requiere: ${requirementText}`);
      await safeReply(interaction, { embeds: [embed], ephemeral: true });
      console.log(`[FILTER] Comando ${commandName}${subcommand ? ' ' + subcommand : ''} BLOQUEADO. Requiere: ${requirementText}`);
      return false;
    }

    console.log(`[FILTER] Comando ${commandName}${subcommand ? ' ' + subcommand : ''} PERMITIDO por política dinámica`);
    return true;
  } catch (error) {
    console.error('[FILTER] Error en filterCommand:', error);
    if (commandName && permissionsConfig[commandName]) {
      try {
        const embed = createErrorEmbed(
          'Acceso Denegado',
          'No se pudieron verificar tus permisos para este comando. Inténtalo de nuevo en unos segundos.'
        );
        await safeReply(interaction, { embeds: [embed], ephemeral: true });
      } catch (_) { }
      return false;
    }
    return true;
  }
};

module.exports = { filterCommand, hasPolicy };
