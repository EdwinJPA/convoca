const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const status = require('../../src/features/servers/presentation/status.command');
const { getOrCreateServer } = require('../../src/features/servers/application/server-service');
const { createTemplate } = require('../../src/features/templates/application/template-service');
const { seedWeaponsFromCatalog } = require('../../src/features/weapons/application/weapon-service');
const categories = require('../../src/features/weapons/presentation/show-all-categories.command');
const weapons = require('../../src/features/weapons/presentation/show-all-weapons.command');
const { useDatabase } = require('./database');

const guild = { id: '100000000000000000', name: 'Servidor' };
const MAX_EMBED_LENGTH = 6000;

useDatabase();

before(async () => {
  await getOrCreateServer(guild.id, guild.name);
  await createTemplate({ title: 'Avalon', description: 'Prueba', weapons: {} }, guild.id);
  await seedWeaponsFromCatalog();
});

const run = async (command) => {
  let reply;
  await command.execute({
    guild,
    client: { ws: { ping: 42 }, uptime: 60_000 },
    async deferReply() { this.deferred = true; },
    editReply: async (payload) => { reply = payload; },
  });
  const [embed] = reply.embeds;
  assert.ok(embed.length <= MAX_EMBED_LENGTH, 'el mensaje cabe en Discord');
  return embed.toJSON();
};

test('/status resume el servidor y sus plantillas', async () => {
  const { title, fields } = await run(status);
  const values = Object.fromEntries(fields.map(({ name, value }) => [name, value]));
  assert.match(title, /Estado del bot/);
  assert.equal(values.Registrado, '✅ Sí');
  assert.equal(values['Plantillas disponibles'], 'Avalon');
});

test('los comandos de catálogo muestran todas las categorías', async () => {
  const list = await run(categories);
  const detail = await run(weapons);
  const total = Number(list.fields[0].value);
  assert.ok(total > 0);
  assert.equal(detail.fields.length, total + 2);
});
