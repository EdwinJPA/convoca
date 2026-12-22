const assert = require('node:assert/strict');
const { test } = require('node:test');
const { registerCommands } = require('../../src/app/command-registrar');
const { withTimeout } = require('../../src/shared/async');

const CLIENT_ID = '100000000000000000';
const GUILD_ID = '200000000000000000';
const definitions = [
  { name: 'raid' },
  { name: 'setup-registro', contexts: [0], integration_types: [0] },
  { name: 'registro-panel', contexts: [0] },
];

const createRest = () => {
  const calls = [];
  return {
    calls,
    put: async (route, { body }) => { calls.push({ method: 'put', route, body }); return body; },
    post: async (route, { body }) => { calls.push({ method: 'post', route, body }); return body; },
  };
};

test('sin servidor de desarrollo registra los comandos globalmente', async () => {
  const rest = createRest();
  const total = await registerCommands(rest, { clientId: CLIENT_ID, guildId: null, registrationGuildIds: [] }, definitions);
  assert.equal(total, 3);
  assert.deepEqual(rest.calls.map(({ route }) => route), [`/applications/${CLIENT_ID}/commands`]);
});

test('con GUILD_ID los registra solo en ese servidor', async () => {
  const rest = createRest();
  await registerCommands(rest, { clientId: CLIENT_ID, guildId: GUILD_ID, registrationGuildIds: [] }, definitions);
  assert.equal(rest.calls[0].route, `/applications/${CLIENT_ID}/guilds/${GUILD_ID}/commands`);
});

test('publica los paneles de registro sin campos exclusivos de comandos globales', async () => {
  const rest = createRest();
  await registerCommands(rest, { clientId: CLIENT_ID, guildId: null, registrationGuildIds: [GUILD_ID] }, definitions);
  const posted = rest.calls.filter(({ method }) => method === 'post').map(({ body }) => body);
  assert.deepEqual(posted, [{ name: 'setup-registro' }, { name: 'registro-panel' }]);
});

test('una petición bloqueada termina con un error de tiempo', async () => {
  await assert.rejects(withTimeout(new Promise(() => {}), 'La prueba superó el límite.', 5), /La prueba superó/);
});
