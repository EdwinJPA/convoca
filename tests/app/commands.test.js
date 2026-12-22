const assert = require('node:assert/strict');
const { after, test } = require('node:test');
const { Collection } = require('discord.js');
const { attachCommands, commands, getCommandDefinitions } = require('../../src/app/commands');
const { hasPolicy } = require('../../src/features/permissions/application/command-filter');
const { client } = require('../../src/shared/discord/client');

after(() => client.destroy());

const EXPECTED = [
  'balance', 'mapa', 'notify', 'raid', 'registro-miembros', 'registro-panel', 'setup', 'setup-registro',
  'setup-utc', 'show_all_categories', 'show_all_weapons', 'split', 'status', 'template',
];

test('publica todos los comandos con una definición serializable', () => {
  const names = getCommandDefinitions().map(({ name }) => name);
  assert.deepEqual([...names].sort(), EXPECTED);
});

test('cada comando es ejecutable y tiene una política de acceso explícita', () => {
  for (const { data, execute } of commands) {
    assert.equal(typeof execute, 'function', data.name);
    assert.ok(hasPolicy(data.name), `${data.name} no tiene política de acceso`);
  }
});

test('los comandos con autocompletado exponen su manejador', () => {
  for (const command of commands) {
    const usesAutocomplete = JSON.stringify(command.data.toJSON()).includes('"autocomplete":true');
    if (usesAutocomplete) assert.equal(typeof command.autocomplete, 'function', command.data.name);
  }
});

test('asocia los comandos al cliente por nombre', () => {
  const fakeClient = { commands: new Collection() };
  attachCommands(fakeClient);
  assert.equal(fakeClient.commands.size, EXPECTED.length);
});
