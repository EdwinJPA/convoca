const express = require('express');
const { version } = require('../../package.json');
const { createLogger } = require('../shared/logger');

const logger = createLogger('app');

const createHttpApp = (client) => {
  const app = express();
  app.disable('x-powered-by');

  app.get('/', (_request, response) => {
    response.json({ name: 'Convoca', status: 'ok', version });
  });

  app.get('/health', (_request, response) => {
    response.json({
      status: 'healthy',
      bot: client.isReady() ? 'connected' : 'disconnected',
      uptime: process.uptime(),
    });
  });

  return app;
};

const startHttpServer = (client, port) => createHttpApp(client).listen(port, () => {
  logger.info(`Servidor HTTP corriendo en puerto ${port}`);
});

module.exports = { createHttpApp, startHttpServer };
