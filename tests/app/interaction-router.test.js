const assert = require('node:assert/strict');
const { after, test } = require('node:test');
const { handleInteraction } = require('../../src/app/interaction-router');
const { client } = require('../../src/shared/discord/client');

after(() => client.destroy());

const createInteraction = (overrides) => {
  const replies = [];
  return {
    replies,
    user: { id: '1' },
    member: { permissions: { has: () => true }, roles: { cache: new Map() } },
    guild: { id: '2' },
    guildId: '2',
    client: { commands: new Map() },
    options: { getSubcommand: () => { throw new Error('sin subcomando'); } },
    isAutocomplete: () => false,
    isChatInputCommand: () => false,
    reply: async (payload) => { replies.push(payload); },
    ...overrides,
  };
};

const commandInteraction = (execute) => createInteraction({
  commandName: 'status',
  isChatInputCommand: () => true,
  client: { commands: new Map([['status', { execute }]]) },
});

test('ejecuta el comando solicitado cuando la política lo permite', async () => {
  let executed = 0;
  await handleInteraction(commandInteraction(async () => { executed += 1; }));
  assert.equal(executed, 1);
});

test('bloquea el comando a quien no cumple la política', async () => {
  let executed = 0;
  const interaction = commandInteraction(async () => { executed += 1; });
  interaction.member.permissions.has = () => false;
  await handleInteraction(interaction);
  assert.equal(executed, 0);
  assert.equal(interaction.replies.length, 1);
});

test('un fallo del comando responde al usuario y no se propaga', async () => {
  const interaction = commandInteraction(async () => { throw new Error('fallo simulado'); });
  await handleInteraction(interaction);
  assert.match(interaction.replies[0].content, /Hubo un error/);
});

test('una interacción caducada no genera una segunda respuesta', async () => {
  const interaction = commandInteraction(async () => {
    throw Object.assign(new Error('Unknown interaction'), { code: 10062 });
  });
  await handleInteraction(interaction);
  assert.equal(interaction.replies.length, 0);
});

test('el autocompletado llega al comando correcto', async () => {
  let completed = 0;
  await handleInteraction(createInteraction({
    commandName: 'raid',
    isAutocomplete: () => true,
    client: { commands: new Map([['raid', { autocomplete: async () => { completed += 1; } }]]) },
  }));
  assert.equal(completed, 1);
});

test('una sesión de configuración de raid caducada avisa en el propio panel', async () => {
  const updates = [];
  await handleInteraction(createInteraction({
    customId: 'raidcfg-ov-sesion',
    isModalSubmit: () => false,
    update: async (payload) => { updates.push(payload); },
  }));
  assert.match(updates[0].content, /sesión ha expirado/);
});

test('un componente desconocido se ignora', async () => {
  const interaction = createInteraction({ customId: 'desconocido:1' });
  await handleInteraction(interaction);
  assert.equal(interaction.replies.length, 0);
});
