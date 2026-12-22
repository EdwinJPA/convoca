const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const { createHttpApp } = require('../../src/app/http-server');

const request = async (client, route) => {
  const server = createHttpApp(client).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${route}`);
    return { headers: response.headers, status: response.status, body: await response.json() };
  } finally {
    server.closeAllConnections();
    server.close();
  }
};

test('/health informa del estado de la conexión con Discord', async () => {
  const online = await request({ isReady: () => true }, '/health');
  const offline = await request({ isReady: () => false }, '/health');
  assert.equal(online.status, 200);
  assert.equal(online.body.bot, 'connected');
  assert.equal(offline.body.bot, 'disconnected');
});

test('la raíz no expone detalles internos del proceso', async () => {
  const { body, headers } = await request({ isReady: () => true }, '/');
  assert.deepEqual(Object.keys(body).sort(), ['name', 'status', 'version']);
  assert.equal(headers.get('x-powered-by'), null);
});
