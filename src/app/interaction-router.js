const { filterCommand } = require('../features/permissions/application/command-filter');
const { handleNotifyResponse, isNotifyResponse } = require('../features/notifications/presentation/notify-response');
const { handleWeaponConfigInteraction } = require('../features/raids/presentation/raid-config-controller');
const { handleConfirmRaidCreate } = require('../features/raids/presentation/raid-confirm-create');
const { handleConfirmRaidEdit } = require('../features/raids/presentation/raid-confirm-edit');
const { routeRaidInteraction } = require('../features/raids/presentation/raid-interactions');
const registrationPanel = require('../features/registration/presentation/registration-panel.command');
const registrationSetup = require('../features/registration/presentation/registration-setup-controller');
const setup = require('../features/setup/presentation/setup.command');
const template = require('../features/templates/presentation/template.command');
const { wrapInteractionMethods } = require('../shared/discord/interaction');
const { isExpiredInteractionError, safeReply } = require('../shared/discord/status-embeds');
const { logInteractionError } = require('../shared/logging');
const { logUncontrolledError } = require('./process-guards');
const { createLogger } = require('../shared/logger');

const logger = createLogger('app');

const hasPrefix = (prefix) => ({ customId }) => customId.startsWith(prefix);

const COMPONENT_ROUTES = [
  { matches: hasPrefix('albion-register:'), handle: registrationPanel.handleInteraction },
  { matches: hasPrefix('regcfg:'), handle: registrationSetup.handleInteraction },
  { matches: hasPrefix('setup:'), handle: setup.handleInteraction },
  { matches: hasPrefix('raidcfg-'), handle: handleWeaponConfigInteraction },
  { matches: hasPrefix('raid_confirm_create-'), handle: handleConfirmRaidCreate },
  { matches: hasPrefix('raid_confirm_edit-'), handle: handleConfirmRaidEdit },
  { matches: isNotifyResponse, handle: handleNotifyResponse },
  { matches: template.canHandleInteraction, handle: template.handleInteraction },
];

const findCommand = (interaction) => {
  const command = interaction.client.commands.get(interaction.commandName);
  if (!command) logger.error(`Comando desconocido: ${interaction.commandName}`);
  return command;
};

const executeCommand = async (interaction) => {
  if (!await filterCommand(interaction)) return;
  const command = findCommand(interaction);
  if (!command) return;
  try {
    await command.execute(interaction);
  } catch (error) {
    logInteractionError('command.execute failed', error);
    if (isExpiredInteractionError(error)) return;
    await safeReply(interaction, { content: 'Hubo un error ejecutando el comando', ephemeral: true });
  }
};

const autocompleteCommand = async (interaction) => {
  const command = findCommand(interaction);
  if (!command?.autocomplete || interaction.responded) return;
  try {
    await command.autocomplete(interaction);
  } catch (error) {
    logInteractionError('autocomplete failed', error);
  }
};

const routeComponent = async (interaction) => {
  if (await routeRaidInteraction(interaction)) return;
  const route = COMPONENT_ROUTES.find(({ matches }) => matches(interaction));
  if (route) await route.handle(interaction);
};

const dispatchInteraction = async (interaction) => {
  wrapInteractionMethods(interaction);
  if (interaction.isAutocomplete()) return autocompleteCommand(interaction);
  if (interaction.isChatInputCommand()) return executeCommand(interaction);
  if (interaction.customId) return routeComponent(interaction);
  return undefined;
};

const handleInteraction = async (interaction) => {
  try {
    await dispatchInteraction(interaction);
  } catch (error) {
    logUncontrolledError(`interacción ${interaction.commandName || interaction.customId || interaction.type}`, error);
    if (isExpiredInteractionError(error) || interaction.isAutocomplete()) return;
    await safeReply(interaction, {
      content: 'Ocurrió un error procesando esta acción. El bot sigue activo: vuelve a intentarlo.',
      ephemeral: true,
    });
  }
};

module.exports = { handleInteraction };
