const { Routes } = require('discord.js');

const REQUEST_TIMEOUT_MS = 20_000;
const REGISTRATION_COMMAND_NAMES = ['setup-registro', 'registro-panel'];

const withTimeout = (promise, operation, timeoutMs = REQUEST_TIMEOUT_MS) => {
  let timer;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${operation} superó ${timeoutMs / 1000} segundos.`)),
      timeoutMs,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

const commandsRoute = ({ clientId, guildId }) => (guildId
  ? Routes.applicationGuildCommands(clientId, guildId)
  : Routes.applicationCommands(clientId));

const toGuildCommand = ({ contexts, integration_types, ...command }) => command;

const replaceCommands = (rest, config, definitions) => withTimeout(
  rest.put(commandsRoute(config), { body: definitions }),
  'El registro de comandos',
);

const listCommands = (rest, config) => withTimeout(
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
      await withTimeout(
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

module.exports = { withTimeout, replaceCommands, listCommands, registerCommands };
