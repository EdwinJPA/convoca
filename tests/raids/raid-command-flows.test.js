const assert = require('node:assert/strict');
const { after, beforeEach, mock, test } = require('node:test');
const { ChannelType, Collection } = require('discord.js');
const templateService = require('../../src/features/templates/application/template-service');
const serverService = require('../../src/features/servers/application/server-service');
const roleCheck = require('../../src/features/permissions/application/role-check');
const RaidEvent = require('../../src/features/raids/infrastructure/raid-event.model');
const raidRegistry = require('../../src/features/raids/application/raid-registry');
const limiter = require('../../src/shared/discord/notification-limiter');
const { client } = require('../../src/shared/discord/client');

const GUILD_ID = '100000000000000000';
const TANK_ROLE = '200000000000000001';
const HEALER_ROLE = '200000000000000002';
const USER_ID = '300000000000000001';

const template = {
  title: 'Avalon',
  description: 'Composición de prueba',
  color: '',
  image: '',
  roles: [TANK_ROLE],
  weapons: {
    dps: { displayName: 'DPS', defaultEmoji: '⚔️', max_players: 2, data: [{ name: 'Arco', emoji: '🏹', units: 2 }] },
  },
};

mock.method(templateService, 'getTemplateByName', async (name) => (name === 'Avalon' ? structuredClone(template) : null));
mock.method(templateService, 'getTemplateNames', async () => [{ name: 'Avalon' }]);
mock.method(serverService, 'getOrCreateServer', async () => ({}));
mock.method(roleCheck, 'checkAuthorizedRole', async () => false);

const raidCommand = require('../../src/features/raids/presentation/raid.command');
const { pendingRaids } = require('../../src/features/raids/application/raid-draft-store');
const { handleConfirmRaidCreate } = require('../../src/features/raids/presentation/raid-confirm-create');
const { clearAllReminders } = require('../../src/features/raids/application/reminder-manager');

const saved = [];
let failSave = false;
mock.method(RaidEvent.prototype, 'save', async function save() {
  if (failSave) throw new Error('fallo simulado de base de datos');
  saved.push(this.toObject());
  return this;
});

const realSetTimeout = globalThis.setTimeout;
mock.method(globalThis, 'setTimeout', (...args) => {
  const timer = realSetTimeout(...args);
  if (args[1] > 1000) timer.unref?.();
  return timer;
});

beforeEach(() => {
  saved.length = 0;
  failSave = false;
  pendingRaids.clear();
  limiter.resetForTests();
  clearAllReminders();
});
after(() => client.destroy());

const createChannel = ({ failures = 0 } = {}) => {
  const sent = [];
  let remaining = failures;
  const channel = {
    id: '400000000000000001',
    type: ChannelType.GuildText,
    sent,
    deleted: 0,
    isTextBased: () => true,
    send: async (payload) => {
      if (remaining > 0) {
        remaining -= 1;
        throw new Error('Discord rechazó el mensaje');
      }
      sent.push(payload);
      return {
        id: `m${sent.length}`,
        attachments: new Collection(),
        edit: async function edit() { return this; },
        delete: async () => { channel.deleted += 1; },
      };
    },
  };
  return channel;
};

const createGuild = (channel, members = []) => ({
  id: GUILD_ID,
  name: 'Servidor',
  channels: { cache: new Collection([[channel.id, channel]]), fetch: async () => channel },
  roles: {
    cache: new Collection([
      [TANK_ROLE, { id: TANK_ROLE, name: 'Tank' }],
      [HEALER_ROLE, { id: HEALER_ROLE, name: 'Healer' }],
      [GUILD_ID, { id: GUILD_ID, name: '@everyone' }],
    ]),
  },
  members: { fetch: async () => new Collection(members.map((member) => [member.id, member])), me: null },
});

const createCommand = (options, { channel = createChannel(), admin = true } = {}) => {
  const replies = [];
  const read = (name) => options[name] ?? null;
  return {
    id: 'draft',
    replies,
    deferred: false,
    replied: false,
    user: { id: USER_ID, username: 'lider', toString: () => `<@${USER_ID}>` },
    member: { permissions: { has: () => admin }, roles: { cache: new Collection() } },
    guild: createGuild(channel),
    channel,
    options: {
      getSubcommand: () => options.subcommand ?? 'create',
      getString: read,
      getRole: read,
      getChannel: read,
      getInteger: read,
      getBoolean: read,
    },
    async deferReply() { this.deferred = true; },
    async editReply(payload) { replies.push(payload); },
    async reply(payload) { replies.push(payload); },
  };
};

const lastText = (interaction) => {
  const payload = interaction.replies.at(-1);
  const embed = payload.embeds?.[0]?.toJSON();
  return [payload.content, embed?.title, embed?.description].filter(Boolean).join(' | ');
};

const validOptions = { template: 'Avalon', time: '23:59' };

test('/raid create abre un borrador con los valores de la plantilla', async () => {
  const interaction = createCommand({ ...validOptions, looters: 2, thread: true, roles_to_join: HEALER_ROLE });
  await raidCommand.execute(interaction);
  const draft = pendingRaids.get('draft');
  assert.equal(draft.mode, 'create');
  assert.equal(draft.templateName, 'Avalon');
  assert.equal(draft.looters, 2);
  assert.equal(draft.threadEnabled, true);
  assert.equal(draft.color, null);
  assert.equal(draft.image, null);
  assert.equal(draft.finalReminder, null);
  assert.deepEqual(draft.finalNotificationRoles, [TANK_ROLE]);
  assert.deepEqual(draft.finalJoinRoles, [HEALER_ROLE]);
  assert.deepEqual(draft.excludedRoleIds, []);
  assert.equal(draft.shouldSendMassDm, true);
  assert.equal(draft.activityChannelId, interaction.channel.id);
  assert.equal(draft.activityCategoryId, null);
  assert.match(lastText(interaction), /Configuración de armas/);
});

const rejections = [
  ['un usuario sin permiso', {}, /Acceso denegado/, { admin: false }],
  ['una plantilla inexistente', { template: 'Otra' }, /Plantilla No Encontrada/],
  ['una hora inválida', { time: '25:00' }, /Error en el Tiempo del Evento/],
  ['un recordatorio ilegible', { reminder: 'pronto' }, /Error en el Tiempo del Recordatorio/],
  ['un recordatorio posterior al evento', { reminder: '48h' }, /Tiempo de Recordatorio Inválido/],
  ['un color inválido', { color: 'rojo' }, /Color Inválido/],
  ['una imagen inválida', { image: 'ftp://imagen' }, /Imagen inválida/],
  ['@everyone como rol de la sala', { voice_visibility_role: { id: GUILD_ID } }, /everyone.*sala del raid/s],
  ['@everyone en los avisos', { roles_to_notify: `<@&${GUILD_ID}>` }, /everyone.*roles_to_notify/s],
  ['roles de aviso desconocidos', { roles_to_notify: 'Fantasma' }, /Roles No Encontrados.*Fantasma/s],
  ['@everyone al restringir inscripciones', { roles_to_join: `<@&${GUILD_ID}>` }, /everyone.*restringir/s],
  ['roles de inscripción desconocidos', { roles_to_join: 'Fantasma' }, /inscribirse.*Fantasma/s],
  ['@everyone como rol excluido', { excluded_roles: `<@&${GUILD_ID}>` }, /everyone.*excluirse/s],
  ['roles excluidos desconocidos', { excluded_roles: 'Fantasma' }, /excluidos.*Fantasma/s],
  ['una categoría de voz inválida', { activity_category: { id: 'x', type: ChannelType.GuildText } }, /Ubicación de actividad inválida/],
];

for (const [name, options, expected, settings] of rejections) {
  test(`/raid create rechaza ${name}`, async () => {
    const interaction = createCommand({ ...validOptions, ...options }, settings);
    await raidCommand.execute(interaction);
    assert.match(lastText(interaction), expected);
    assert.equal(pendingRaids.size, 0);
  });
}

const confirm = async ({ draft = {}, channel = createChannel(), members = [] } = {}) => {
  pendingRaids.set('draft', {
    mode: 'create',
    templateName: 'Avalon',
    template: structuredClone(template),
    eventTimestamp: Math.floor(Date.now() / 1000) + 7200,
    time: '23:59',
    title: 'Raid de prueba',
    description: null,
    color: null,
    image: null,
    finalReminder: null,
    finalNotificationRoles: [TANK_ROLE],
    finalJoinRoles: [],
    excludedRoleIds: [],
    shouldSendMassDm: false,
    looters: 1,
    threadEnabled: false,
    activityChannelId: channel.id,
    guildId: GUILD_ID,
    user: { id: USER_ID, username: 'lider', toString: () => `<@${USER_ID}>` },
    weaponOverrides: { groups: {} },
    ...draft,
  });
  const updates = [];
  await handleConfirmRaidCreate({
    customId: 'raid_confirm_create-draft',
    user: { id: USER_ID },
    guild: createGuild(channel, members),
    update: async (payload) => { updates.push(payload); },
  });
  for (const raid of saved) raidRegistry.unregister(raid.eventId);
  return { channel, content: updates.at(-1).content };
};

test('confirmar publica el raid, menciona los roles y lo guarda', async () => {
  const { channel, content } = await confirm();
  assert.match(content, /^✅ Raid \*\*#[A-Z2-9]{6}\*\* publicado correctamente\.$/);
  assert.deepEqual(channel.sent[0].allowedMentions, { roles: [TANK_ROLE] });
  assert.equal(saved.length, 1);
  assert.equal(saved[0].title, 'Raid de prueba');
  assert.equal(saved[0].description, 'Composición de prueba');
  assert.equal(saved[0].messageId, 'm1');
  assert.equal(saved[0].looters.max, 1);
  assert.equal(pendingRaids.size, 0);
});

test('si fallan las menciones, publica el raid y las reintenta aparte', async () => {
  const { channel, content } = await confirm({ channel: createChannel({ failures: 1 }) });
  assert.match(content, /publicado correctamente/);
  assert.equal(channel.sent.length, 2);
  assert.equal(channel.sent[0].allowedMentions, undefined);
  assert.deepEqual(channel.sent[1].allowedMentions, { roles: [TANK_ROLE] });
});

test('si Discord rechaza la publicación no se guarda nada', async () => {
  const { content } = await confirm({ channel: createChannel({ failures: 2 }) });
  assert.match(content, /No se pudo publicar el raid/);
  assert.equal(saved.length, 0);
});

test('si falla la base de datos se retira el mensaje publicado', async () => {
  failSave = true;
  const { channel, content } = await confirm();
  assert.match(content, /No se pudo guardar el raid/);
  assert.equal(channel.deleted, 1);
});

test('un hilo que no se puede crear se avisa sin impedir la publicación', async () => {
  const { content } = await confirm({ draft: { threadEnabled: true } });
  assert.match(content, /publicado correctamente\. \(.+\)/);
  assert.equal(saved.length, 1);
});

test('los roles borrados se omiten y se avisa al líder', async () => {
  const { channel, content } = await confirm({
    draft: { finalNotificationRoles: ['200000000000000009'], finalJoinRoles: ['200000000000000008'] },
  });
  assert.match(content, /1 rol\(es\) ya no existen/);
  assert.match(content, /1 rol\(es\) de inscripción ya no existen y se omitieron/);
  assert.equal(channel.sent[0].allowedMentions, undefined);
});

test('el aviso masivo llega solo a los miembros con el rol', async () => {
  const received = [];
  const member = (id, roles) => ({
    id,
    user: { bot: false },
    roles: { cache: new Collection(roles.map((role) => [role, {}])) },
    send: async (payload) => { received.push({ id, payload }); },
  });
  await confirm({ draft: { shouldSendMassDm: true }, members: [member('a', [TANK_ROLE]), member('b', [HEALER_ROLE])] });
  await limiter.enqueueDmBatch(GUILD_ID, async () => {});
  assert.deepEqual(received.map(({ id }) => id), ['a']);
  assert.match(received[0].payload.embeds[0].toJSON().title, /Raid de prueba/);
});

test('el autocompletado ofrece plantillas y roles', async () => {
  const complete = async (subcommand, name, value) => {
    let choices;
    await raidCommand.autocomplete({
      guild: createGuild(createChannel()),
      options: { getSubcommand: () => subcommand, getFocused: () => ({ name, value }) },
      respond: async (result) => { choices = result; },
    });
    return choices;
  };
  assert.deepEqual(await complete('create', 'template', ''), [{ name: 'Avalon', value: 'Avalon' }]);
  assert.ok((await complete('edit', 'roles_to_join', 'tan')).some(({ name }) => name.includes('Tank')));
  assert.equal(await complete('edit', 'template', ''), undefined);
  assert.equal(await complete('kick', 'raid_id', ''), undefined);
});

const editableRaid = () => new RaidEvent({
  eventId: 'EDT234',
  guildId: GUILD_ID,
  channelId: '400000000000000001',
  messageId: 'm1',
  templateName: 'Avalon',
  title: 'Original',
  description: 'Texto',
  time: '20:00',
  eventTimestamp: Math.floor(Date.now() / 1000) + 86_400,
  leaderId: USER_ID,
  stateVersion: 2,
  status: 'active',
  rolesToNotify: [TANK_ROLE],
});

const edit = async (options) => {
  raidRegistry.register({ raidId: 'EDT234', raid: editableRaid(), message: null, templateName: 'Avalon' });
  const interaction = createCommand({ subcommand: 'edit', raid_id: 'edt234', ...options });
  await raidCommand.execute(interaction);
  raidRegistry.unregister('EDT234');
  return interaction;
};

test('/raid edit parte de los datos actuales y aplica los cambios pedidos', async () => {
  await edit({ title: 'Nuevo', roles_to_join: HEALER_ROLE, reminder: '0' });
  const draft = pendingRaids.get('draft');
  assert.equal(draft.mode, 'edit');
  assert.equal(draft.raidId, 'EDT234');
  assert.equal(draft.title, 'Nuevo');
  assert.equal(draft.description, 'Texto');
  assert.equal(draft.finalReminder, null);
  assert.deepEqual(draft.finalNotificationRoles, [TANK_ROLE]);
  assert.deepEqual(draft.finalJoinRoles, [HEALER_ROLE]);
  assert.equal(draft.weaponsLocked, false);
  assert.equal(draft.looters, 0);
});

const editRejections = [
  ['una hora inválida', { time: '99:00' }, /Hora inválida/],
  ['un color inválido', { color: 'rojo' }, /Color inválido/],
  ['una imagen inválida', { image: 'ftp://x' }, /http o https/],
  ['@everyone en los avisos', { roles_to_notify: `<@&${GUILD_ID}>` }, /everyone.*no está permitido/],
  ['@everyone al restringir', { roles_to_join: `<@&${GUILD_ID}>` }, /everyone.*restringir/],
  ['@everyone como excluido', { excluded_roles: `<@&${GUILD_ID}>` }, /everyone.*excluirse/],
  ['roles desconocidos', { excluded_roles: 'Fantasma' }, /No se encontraron estos roles: .*Fantasma/],
];

for (const [name, options, expected] of editRejections) {
  test(`/raid edit rechaza ${name}`, async () => {
    const interaction = await edit(options);
    assert.match(lastText(interaction), expected);
    assert.equal(pendingRaids.size, 0);
  });
}
