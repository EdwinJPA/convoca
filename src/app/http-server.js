const express = require('express');
const { version } = require('../../package.json');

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
  console.log(`[INFO] Servidor HTTP corriendo en puerto ${port}`);
});

module.exports = { createHttpApp, startHttpServer };
