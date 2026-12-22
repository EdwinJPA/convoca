const mongoose = require('mongoose');
const raidRegistry = require('../features/raids/application/raid-registry');
const { clearAllReminders } = require('../features/raids/application/reminder-manager');
const { createLogger } = require('../shared/logger');

const logger = createLogger('app');

const LOG_WINDOW_MS = 60 * 1000;
const MAX_LOGS_PER_WINDOW = 30;

let windowStart = 0;
let loggedInWindow = 0;
let suppressed = 0;
let shuttingDown = false;

const shouldLog = () => {
  const now = Date.now();

  if (now - windowStart > LOG_WINDOW_MS) {
    if (suppressed > 0) {
      logger.error(`${suppressed} error(es) adicionales omitidos en el último minuto`);
    }
    windowStart = now;
    loggedInWindow = 0;
    suppressed = 0;
  }

  if (loggedInWindow >= MAX_LOGS_PER_WINDOW) {
    suppressed += 1;
    return false;
  }

  loggedInWindow += 1;
  return true;
};

const logUncontrolledError = (origin, error) => {
  if (!shouldLog()) return;

  const code = error?.code !== undefined ? ` (code ${error.code})` : '';
  const message = error?.message || String(error);
  logger.error(`${origin}${code}: ${message}`);

  if (error?.stack) {
    logger.error(error.stack);
  }
};

const installProcessGuards = (client) => {
  if (!global.__processGuardsInstalled) {
    global.__processGuardsInstalled = true;

    process.on('unhandledRejection', (reason) => {
      logUncontrolledError('Promesa rechazada sin capturar', reason);
    });

    process.on('uncaughtException', (error) => {
      logUncontrolledError('Excepción sin capturar', error);
    });

    process.on('SIGTERM', () => {
      if (shuttingDown) return;
      shuttingDown = true;
      logger.info('SIGTERM recibido, guardando estado antes de cerrar...');

      const timeout = setTimeout(() => {
        logger.error('El cierre ordenado superó 10 segundos; terminando el proceso.');
        process.exit(1);
      }, 10_000);
      timeout.unref?.();

      (async () => {
        try {
          await raidRegistry.flushAll();
          clearAllReminders();
          if (client?.destroy) await client.destroy();
          if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
          clearTimeout(timeout);
          process.exit(0);
        } catch (error) {
          clearTimeout(timeout);
          logUncontrolledError('Error durante el cierre ordenado', error);
          process.exit(1);
        }
      })();
    });
  }

  if (!client || client.__processGuardsInstalled) return;
  client.__processGuardsInstalled = true;

  client.on('error', (error) => logUncontrolledError('Error del cliente de Discord', error));
  client.on('shardError', (error) => logUncontrolledError('Error del shard', error));

  client.on('shardDisconnect', (event, shardId) => {
    logger.warn(`Shard ${shardId} desconectado (${event?.code}); discord.js intentará reconectar`);
  });

  client.on('shardReconnecting', (shardId) => {
    logger.info(`Shard ${shardId} reconectando...`);
  });

  client.on('shardResume', (shardId) => {
    logger.info(`Shard ${shardId} reconectado`);
  });

  client.on('invalidated', () => {
    logger.error('Sesión de Discord invalidada, no es recuperable. Saliendo para que el host reinicie.');
    process.exit(1);
  });
};

module.exports = {
  installProcessGuards,
  logUncontrolledError,
};
