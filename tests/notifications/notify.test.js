const assert = require('node:assert/strict');
const { afterEach, beforeEach, mock, test } = require('node:test');
const { Collection } = require('discord.js');
const NotifyEvent = require('../../src/features/notifications/infrastructure/notify-event.model');
const { execute } = require('../../src/features/notifications/presentation/notify.command');
const { handleNotifyResponse } = require('../../src/features/notifications/presentation/notify-response');
const limiter = require('../../src/shared/discord/notification-limiter');

const ROLE = { id: 'role-1', name: 'Tank' };

beforeEach(() => limiter.resetForTests());
afterEach(() => mock.restoreAll());

const createMember = (id, { bot = false, roles = [] } = {}) => ({
  id,
  user: { bot },
  received: [],
  roles: { cache: new Collection(roles.map((role) => [role, {}])) },
  async send(payload) { this.received.push(payload); },
});

const createInteraction = ({ members = [], role = null } = {}) => {
  const posted = { payloads: [], deleted: 0 };
  const replies = [];
  return {
    posted,
    replies,
    user: { id: 'author' },
    member: { permissions: { has: () => true } },
    guild: { id: 'guild', name: 'Servidor', members: { fetch: async () => new Collection(members.map((member) => [member.id, member])) } },
    channel: {
      id: 'channel',
      send: async (payload) => {
        posted.payloads.push(payload);
        return { id: 'message', url: 'https://example.com/m', delete: async () => { posted.deleted += 1; } };
      },
    },
    options: {
      getString: (name) => ({ mensaje: 'Salida', hora: '21:00' })[name],
      getRole: (name) => (name === 'rol_1' ? role : null),
    },
    deferReply: async () => {},
    editReply: async (payload) => { replies.push(payload); },
  };
};

const titles = (payload) => payload.embeds[0].toJSON().fields.map(({ name }) => name);

test('publica la notificación y avisa solo a los miembros humanos con el rol', async () => {
  mock.method(NotifyEvent.prototype, 'save', async function save() { return this; });
  const target = createMember('a', { roles: [ROLE.id] });
  const other = createMember('b');
  const bot = createMember('c', { bot: true, roles: [ROLE.id] });
  const interaction = createInteraction({ members: [target, other, bot], role: ROLE });
  await execute(interaction);
  await limiter.enqueueDmBatch('guild', async () => {});
  assert.match(interaction.replies[0].content, /\*\*@Tank\*\* \(1 usuarios\)/);
  assert.ok(titles(interaction.posted.payloads[0]).includes('⏳ Sin responder (2)'));
  assert.deepEqual([target, other, bot].map(({ received }) => received.length), [1, 0, 0]);
});

test('retira el mensaje si no se puede guardar', async () => {
  mock.method(NotifyEvent.prototype, 'save', async () => { throw new Error('fallo simulado'); });
  const interaction = createInteraction();
  await execute(interaction);
  assert.match(interaction.replies[0].content, /No se pudo guardar la notificación/);
  assert.equal(interaction.posted.deleted, 1);
});

test('limita los avisos masivos repetidos', async () => {
  mock.method(NotifyEvent.prototype, 'save', async function save() { return this; });
  await execute(createInteraction({ role: ROLE }));
  const repeated = createInteraction({ role: ROLE });
  await execute(repeated);
  assert.match(repeated.replies[0].content, /en espera para evitar abuso/);
  assert.equal(repeated.posted.payloads.length, 0);
});

test('responder actualiza el panel con la asistencia guardada', async () => {
  mock.method(NotifyEvent, 'findOneAndUpdate', async () => ({
    message: 'Salida', hora: '21:00', createdBy: 'author', attending: ['a'], not_attending: [], totalMembers: 3,
  }));
  const updates = [];
  await handleNotifyResponse({
    customId: 'notify_attending-ABC',
    user: { id: 'a' },
    update: async (payload) => { updates.push(payload); },
    followUp: async () => {},
  });
  assert.deepEqual(titles(updates[0]), ['✅ Asistirán (1)', '❌ No asistirán (0)', '⏳ Sin responder (2)']);
});
