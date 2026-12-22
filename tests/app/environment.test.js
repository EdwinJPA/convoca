const assert = require('node:assert/strict');
const { afterEach, beforeEach, test } = require('node:test');
const { getHttpPort, isDev, loadDiscordConfig } = require('../../src/config/environment');

const NAMES = ['DISCORD_TOKEN', 'TOKEN', 'CLIENT_ID', 'GUILD_ID', 'REGISTRATION_COMMAND_GUILD_IDS', 'PORT'];
let previous;

beforeEach(() => {
  previous = NAMES.map((name) => [name, process.env[name]]);
  for (const name of NAMES) delete process.env[name];
});

afterEach(() => {
  for (const [name, value] of previous) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

test('indica todas las variables obligatorias que faltan', () => {
  assert.throws(loadDiscordConfig, /DISCORD_TOKEN, CLIENT_ID/);
});

test('acepta TOKEN como alternativa y elimina servidores repetidos', () => {
  process.env.TOKEN = 'token';
  process.env.CLIENT_ID = 'client';
  process.env.REGISTRATION_COMMAND_GUILD_IDS = '100000000000000000, 100000000000000000';
  assert.deepEqual(loadDiscordConfig(), {
    token: 'token',
    clientId: 'client',
    guildId: null,
    registrationGuildIds: ['100000000000000000'],
  });
});

test('rechaza identificadores de servidor inválidos', () => {
  process.env.TOKEN = 'token';
  process.env.CLIENT_ID = 'client';
  process.env.REGISTRATION_COMMAND_GUILD_IDS = 'servidor';
  assert.throws(loadDiscordConfig, /ID de servidor inválido/);
});

test('GUILD_ID determina el entorno y PORT tiene un valor por defecto', () => {
  assert.equal(isDev(), false);
  process.env.GUILD_ID = '100000000000000000';
  assert.equal(isDev(), true);
  assert.equal(getHttpPort(), 3000);
});
