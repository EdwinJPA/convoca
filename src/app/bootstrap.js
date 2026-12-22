const path = require('node:path');
const { REST } = require('discord.js');
const { loadDiscordConfig, getHttpPort } = require('../config/environment');
const { client } = require('../shared/discord/client');
const { connectDB } = require('../database/connection');
const { ensureCollections } = require('../database/bootstrap');
const { seedWeaponsFromCatalog } = require('../features/weapons/application/weapon-service');
const { getWeaponsPath } = require('../features/weapons/infrastructure/weapon-catalog');
const { attachCommands, getCommandDefinitions } = require('./commands');
const { registerCommands } = require('./command-registrar');
const { registerEvents } = require('./events');
const { startHttpServer } = require('./http-server');
const { installProcessGuards } = require('./process-guards');

const seedWeapons = async () => {
  try {
    const { insertadas, total } = await seedWeaponsFromCatalog();
    console.log(`[INFO] Catálogo ${path.basename(getWeaponsPath())}: ${insertadas} arma(s) nuevas, ${total} en total`);
  } catch (error) {
    console.error('[ERROR] No se pudieron cargar las armas:', error);
  }
};

const publishCommands = async (config) => {
  try {
    const rest = new REST().setToken(config.token);
    const total = await registerCommands(rest, config, getCommandDefinitions());
    console.log(`[INFO] ${total} comandos registrados ${config.guildId ? 'en el servidor de desarrollo' : 'globalmente'}`);
  } catch (error) {
    console.error('[ERROR] No se pudieron registrar los comandos; el bot continúa con los existentes:', error);
  }
};

const start = async () => {
  installProcessGuards(client);
  startHttpServer(client, getHttpPort());
  try {
    const config = loadDiscordConfig();
    await connectDB();
    await ensureCollections();
    await seedWeapons();
    attachCommands(client);
    registerEvents(client);
    await publishCommands(config);
    await client.login(config.token);
  } catch (error) {
    console.error('[ERROR] Error inicializando el bot:', error);
    process.exit(1);
  }
};

module.exports = { start };
