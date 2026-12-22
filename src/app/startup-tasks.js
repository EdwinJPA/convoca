const { getOrCreateServer } = require('../features/servers/application/server-service');
const { closeExpiredRaids, recoverActiveRaids } = require('../features/raids/application/raid-recovery');
const { sweepRegistrations } = require('../features/registration/application/registration-service');
const { startDailyRegistrationCheck } = require('../features/registration/application/registration-scheduler');
const { syncConfiguredGuildMembers } = require('../features/member-logs/application/member-log-service');
const { recoverTemporaryVoiceChannels } = require('../features/temporary-voice/application/temporary-voice-service');
const { startUtcClockUpdater } = require('../features/utc-clock/application/utc-clock-service');
const { createLogger } = require('../shared/logger');

const logger = createLogger('app');

const RAID_CLEANUP_INTERVAL_MS = 30 * 60 * 1000;
const REGISTRATION_SWEEP_INTERVAL_MS = 5 * 60 * 1000;

const syncServers = async (client) => {
  for (const [guildId, guild] of client.guilds.cache) {
    await getOrCreateServer(guildId, guild.name);
  }
};

const STARTUP_TASKS = [
  ['revisión diaria de registros', async (client) => { startDailyRegistrationCheck(client); }],
  ['sincronización de servidores', syncServers],
  ['recuperación de raids', recoverActiveRaids],
  ['sincronización de miembros', syncConfiguredGuildMembers],
  ['recuperación de salas temporales', recoverTemporaryVoiceChannels],
  ['relojes UTC', async (client) => { await startUtcClockUpdater(client); }],
];

const runTask = async (name, task, client) => {
  try {
    const result = await task(client);
    logger.info(`Tarea completada: ${name}${result === undefined ? '' : ` ${JSON.stringify(result)}`}`);
  } catch (error) {
    logger.error(`Falló la tarea "${name}":`, error);
  }
};

const runPeriodically = (name, task, client, intervalMs) => {
  setInterval(async () => {
    try {
      await task(client);
    } catch (error) {
      logger.error(`Falló la tarea periódica "${name}":`, error);
    }
  }, intervalMs).unref();
};

const runStartupTasks = async (client) => {
  runPeriodically('limpieza de raids', closeExpiredRaids, client, RAID_CLEANUP_INTERVAL_MS);
  for (const [name, task] of STARTUP_TASKS) await runTask(name, task, client);
  runPeriodically('revisión de registros', sweepRegistrations, client, REGISTRATION_SWEEP_INTERVAL_MS);
  await runTask('revisión de registros', async () => { await sweepRegistrations(client); }, client);
};

module.exports = { runStartupTasks };
