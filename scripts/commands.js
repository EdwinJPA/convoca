const { REST } = require('discord.js');
const { loadDiscordConfig } = require('../src/config/environment');
const { getCommandDefinitions } = require('../src/app/commands');
const { listCommands, registerCommands, replaceCommands } = require('../src/app/command-registrar');

const actions = {
  async deploy(rest, config) {
    const total = await registerCommands(rest, config, getCommandDefinitions());
    console.log(`${total} comandos publicados.`);
  },
  async list(rest, config) {
    const registered = await listCommands(rest, config);
    for (const { name, description } of registered) console.log(`/${name} - ${description}`);
    console.log(`${registered.length} comandos registrados.`);
  },
  async clear(rest, config) {
    await replaceCommands(rest, config, []);
    console.log('Comandos eliminados.');
  },
};

const main = async () => {
  const action = actions[process.argv[2]];
  if (!action) throw new Error(`Uso: node scripts/commands.js <${Object.keys(actions).join('|')}>`);
  const config = loadDiscordConfig();
  await action(new REST().setToken(config.token), config);
};

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => process.exit());
