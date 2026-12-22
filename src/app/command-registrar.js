const { Routes } = require('discord.js');
const { withTimeout } = require('../shared/async');

const REQUEST_TIMEOUT_MS = 20_000;
const REGISTRATION_COMMAND_NAMES = ['setup-registro', 'registro-panel'];

const request = (promise, operation) => withTimeout(
  promise,
  `${operation} superó ${REQUEST_TIMEOUT_MS / 1000} segundos.`,
  REQUEST_TIMEOUT_MS,
);

const commandsRoute = ({ clientId, guildId }) => (guildId
  ? Routes.applicationGuildCommands(clientId, guildId)
  : Routes.applicationCommands(clientId));

const toGuildCommand = ({ contexts, integration_types, ...command }) => command;

const replaceCommands = (rest, config, definitions) => request(
  rest.put(commandsRoute(config), { body: definitions }),
  'El registro de comandos',
);

const listCommands = (rest, config) => request(
  rest.get(commandsRoute(config)),
  'La consulta de comandos',
);

const publishRegistrationPanels = async (rest, config, definitions) => {
  const panels = definitions.filter(({ name }) => REGISTRATION_COMMAND_NAMES.includes(name));
  if (panels.length !== REGISTRATION_COMMAND_NAMES.length) {
    throw new Error('Falta uno de los comandos de registro.');
  }
  for (const guildId of config.registrationGuildIds) {
    for (const panel of panels) {
      await request(
        rest.post(commandsRoute({ clientId: config.clientId, guildId }), { body: toGuildCommand(panel) }),
        `El registro del panel en el servidor ${guildId}`,
      );
    }
  }
};

const registerCommands = async (rest, config, definitions) => {
  const registered = await replaceCommands(rest, config, definitions);
  if (config.registrationGuildIds.length > 0) {
    await publishRegistrationPanels(rest, config, definitions);
  }
  return registered.length;
};

module.exports = { replaceCommands, listCommands, registerCommands };
