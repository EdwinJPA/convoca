const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Collection } = require('discord.js');
const command = require('../../src/features/templates/presentation/template.command');
const { createTemplate, getTemplatesByServer } = require('../../src/features/templates/application/template-service');
const { useDatabase } = require('./database');

const GUILD_ID = '100000000000000000';

useDatabase();

const createInteraction = ({ admin = true, ...properties }) => {
  const interaction = {
    guild: { id: GUILD_ID, name: 'Servidor' },
    guildId: GUILD_ID,
    user: { id: '1' },
    member: { permissions: { has: () => admin }, roles: { cache: new Collection() } },
    async deferReply() { this.deferred = true; },
    async deferUpdate() { this.deferred = true; },
    editReply: async (payload) => { interaction.reply = payload; },
    ...properties,
  };
  return interaction;
};

const run = async (subcommand, options = {}, settings = {}) => {
  const interaction = createInteraction({
    ...settings,
    options: { getSubcommand: () => subcommand, getString: (name) => options[name], getAttachment: () => options.json },
  });
  await command.execute(interaction);
  return interaction.reply;
};

const press = async (customId, settings) => {
  const interaction = createInteraction({ customId, isMessageComponent: () => true, ...settings });
  await command.handleInteraction(interaction);
  return interaction.reply;
};

const titleOf = ({ embeds }) => embeds[0].toJSON().title;
const names = async () => (await getTemplatesByServer(GUILD_ID)).map(({ title }) => title).sort();

test('el ciclo completo de una plantilla se guarda en la base de datos', async () => {
  assert.match(titleOf(await run('list')), /No hay plantillas/);
  await createTemplate({
    title: 'Avalon',
    description: 'Prueba',
    weapons: { dps: { displayName: 'DPS', defaultEmoji: '⚔️', data: [{ name: 'Arco', emoji: '🏹', units: 2 }] } },
  }, GUILD_ID);

  assert.match(titleOf(await run('clone', { template: 'Avalon', name: 'Copia' })), /clonada/);
  assert.match(titleOf(await run('clone', { template: 'Avalon', name: 'Copia' })), /ya en uso/);
  assert.match(titleOf(await run('rename', { template: 'Copia', new_template_name: 'Reserva' })), /renombrada/);
  assert.match(titleOf(await run('rename', { template: 'Nada', new_template_name: 'X' })), /no encontrada/);
  assert.deepEqual(await names(), ['Avalon', 'Reserva']);

  const { files: [file] } = await run('export', { template: 'Avalon' });
  assert.equal(JSON.parse(file.attachment.toString('utf8')).weapons.dps.data[0].name, 'Arco');

  const { components: [row] } = await run('delete', { template: 'Reserva' });
  const [confirm, cancel] = row.components.map(({ data }) => data.custom_id);
  assert.match(titleOf(await press(cancel)), /cancelada/);
  assert.match(titleOf(await press(confirm, { admin: false })), /Sin permisos/);
  assert.deepEqual(await names(), ['Avalon', 'Reserva']);
  assert.match(titleOf(await press(confirm)), /eliminada/);
  assert.match(titleOf(await press(confirm)), /no encontrada/);
  assert.deepEqual(await names(), ['Avalon']);
});

test('importar rechaza archivos que no son una plantilla', async () => {
  const reply = await run('import', { template_name: 'Mala', json: { name: 'datos.txt', size: 10, url: 'https://example.com/datos.txt' } });
  assert.match(titleOf(reply), /Error al importar/);
  assert.ok(!(await names()).includes('Mala'));
});
