const assert = require('node:assert/strict');
const { after, before, beforeEach, test } = require('node:test');
const { ChannelType, Collection } = require('discord.js');
const { handleInteraction } = require('../../src/app/interaction-router');
const { attachCommands } = require('../../src/app/commands');
const { recoverActiveRaids } = require('../../src/features/raids/application/raid-recovery');
const raidRegistry = require('../../src/features/raids/application/raid-registry');
const { clearAllReminders, getActiveReminders } = require('../../src/features/raids/application/reminder-manager');
const RaidEvent = require('../../src/features/raids/infrastructure/raid-event.model');
const { createTemplate } = require('../../src/features/templates/application/template-service');
const { client: discordClient } = require('../../src/shared/discord/client');
const { useDatabase } = require('./database');

const GUILD_ID = '100000000000000000';
const CHANNEL_ID = '400000000000000001';
const LEADER = '300000000000000001';
const PLAYERS = ['300000000000000002', '300000000000000003', '300000000000000004'];

useDatabase();

const messages = new Collection();
const directMessages = [];

const channel = {
  id: CHANNEL_ID,
  type: ChannelType.GuildText,
  isTextBased: () => true,
  permissionsFor: () => ({ has: () => true }),
  messages: { fetch: async (id) => messages.get(id) },
  send: async (payload) => {
    const message = { id: `m${messages.size + 1}`, payload, attachments: new Collection() };
    message.edit = async (next) => {
      message.payload = next;
      return message;
    };
    messages.set(message.id, message);
    return message;
  },
};

const createMember = (id) => ({
  id,
  user: { id, bot: false },
  permissions: { has: () => id === LEADER },
  roles: { cache: new Collection() },
  send: async ({ content }) => { directMessages.push([id, content]); },
});

const members = new Collection([LEADER, ...PLAYERS].map((id) => [id, createMember(id)]));
const guild = {
  id: GUILD_ID,
  name: 'Servidor',
  channels: { cache: new Collection([[CHANNEL_ID, channel]]), fetch: async () => channel },
  roles: { cache: new Collection() },
  members: { cache: members, fetch: async (query) => (typeof query === 'string' ? members.get(query) : members) },
};
const client = { commands: new Collection(), guilds: { cache: new Collection([[GUILD_ID, guild]]) }, channels: { fetch: async () => channel } };

let lastInteractionId = 0;

const interact = async (userId, properties) => {
  const replies = [];
  const record = async (payload) => { replies.push(payload); };
  lastInteractionId += 1;
  const interaction = {
    id: String(lastInteractionId),
    client,
    guild,
    guildId: GUILD_ID,
    channel,
    channelId: CHANNEL_ID,
    user: { id: userId, username: `user-${userId.at(-1)}`, toString: () => `<@${userId}>` },
    member: members.get(userId),
    deferred: false,
    replied: false,
    isAutocomplete: () => false,
    isChatInputCommand: () => false,
    isModalSubmit: () => false,
    async deferReply() { this.deferred = true; },
    async deferUpdate() { this.deferred = true; },
    reply: record,
    editReply: record,
    followUp: record,
    update: record,
    ...properties,
  };
  await handleInteraction(interaction);
  return { id: interaction.id, replies };
};

const runCommand = (userId, subcommand, options) => {
  const read = (name) => options[name] ?? null;
  return interact(userId, {
    commandName: 'raid',
    isChatInputCommand: () => true,
    options: {
      getSubcommand: () => subcommand,
      getString: read,
      getInteger: read,
      getBoolean: read,
      getChannel: read,
      getRole: read,
      getUser: read,
    },
  });
};

const press = (userId, raidId, action, values) => interact(userId, {
  customId: `raid:${action}:${raidId}`,
  message: messages.last(),
  values,
});

const loadRaid = () => RaidEvent.findOne().sort({ _id: -1 }).lean();
const occupants = (raid) => raid.slots.flatMap(({ users }) => users.map(({ userId }) => userId));
const absentees = (raid) => raid.attendance.absent.map(({ userId }) => userId);
const panelTitle = () => messages.last().payload.embeds[0].toJSON().title;

const publishRaid = async () => {
  const { id } = await runCommand(LEADER, 'create', { template: 'Avalon', time: '23:59', looters: 1 });
  const { replies } = await interact(LEADER, { customId: `raid_confirm_create-${id}`, message: { id: 'panel' } });
  assert.match(replies.at(-1).content, /publicado correctamente/);
  return loadRaid();
};

before(async () => {
  attachCommands(client);
  await createTemplate({
    title: 'Avalon',
    description: 'Prueba',
    weapons: {
      dps: { displayName: 'DPS', defaultEmoji: '⚔️', max_players: 2, data: [{ name: 'Arco', emoji: '🏹', units: 2 }] },
    },
  }, GUILD_ID);
});

beforeEach(() => { directMessages.length = 0; });

after(async () => {
  clearAllReminders();
  await discordClient.destroy();
});

const flush = async () => {
  for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setTimeout(resolve, 5));
};

test('una raid conserva plazas, espera y asistencia de principio a fin', async () => {
  const { eventId, slots: [{ slotId }] } = await publishRaid();

  await Promise.all(PLAYERS.map((playerId) => press(playerId, eventId, 'join', [slotId])));
  let raid = await loadRaid();
  assert.equal(occupants(raid).length, 2, 'tres pulsaciones simultáneas no superan el cupo');

  const waiting = PLAYERS.find((playerId) => !occupants(raid).includes(playerId));
  const [leaving] = occupants(raid);
  await press(waiting, eventId, 'waitpick', [slotId]);
  raid = await loadRaid();
  assert.deepEqual(raid.waitlist.map(({ userId }) => userId), [waiting]);

  await press(leaving, eventId, 'cannotgo');
  await flush();
  raid = await loadRaid();
  assert.ok(occupants(raid).includes(waiting), 'la plaza libre pasa a quien esperaba');
  assert.equal(raid.waitlist.length, 0);
  assert.ok(directMessages.some(([userId, content]) => userId === waiting && content.includes('Se liberó un cupo')));

  const { replies } = await runCommand(LEADER, 'close', { raid_id: eventId });
  assert.match(replies.at(-1).content, /finalizado/);
  raid = await loadRaid();
  assert.equal(raid.status, 'closed');
  assert.match(panelTitle(), /FINALIZADO/);

  await press(leaving, eventId, 'join', [slotId]);
  assert.ok(!occupants(await loadRaid()).includes(leaving), 'una raid cerrada no admite inscripciones');
});

test('tras un reinicio la raid sigue activa y admite inscripciones', async () => {
  const { eventId, slots: [{ slotId }] } = await publishRaid();
  await RaidEvent.updateOne({ eventId }, { reminder: '1m', eventTimestamp: Math.floor(Date.now() / 1000) + 7200 });
  raidRegistry.unregister(eventId);

  const summary = await recoverActiveRaids(client);
  assert.equal(summary.reattached, 1);
  assert.ok(getActiveReminders().has(eventId));

  await press(PLAYERS[0], eventId, 'join', [slotId]);
  assert.deepEqual(occupants(await loadRaid()), [PLAYERS[0]]);
});

test('un jugador sin permisos no puede cerrar la raid', async () => {
  const { eventId } = await loadRaid();
  const { replies } = await runCommand(PLAYERS[1], 'close', { raid_id: eventId });
  assert.match(replies.at(-1).embeds[0].toJSON().title, /Acceso Denegado/);
  assert.equal((await loadRaid()).status, 'active');
});

test('expulsar libera la plaza, avisa y promueve a quien esperaba', async () => {
  const { eventId, slots: [{ slotId }] } = await publishRaid();
  for (const playerId of PLAYERS.slice(0, 2)) await press(playerId, eventId, 'join', [slotId]);
  await press(PLAYERS[2], eventId, 'waitpick', [slotId]);

  const target = { id: PLAYERS[0], username: 'user-2', send: async ({ content }) => { directMessages.push([PLAYERS[0], content]); } };
  const { replies } = await runCommand(LEADER, 'kick', { raid_id: eventId, usuario: target });
  await flush();
  assert.match(replies.at(-1).content, /expulsado.*promovido/);
  assert.deepEqual(occupants(await loadRaid()).sort(), [PLAYERS[1], PLAYERS[2]].sort());
  assert.deepEqual(directMessages.map(([userId]) => userId).filter((userId) => userId !== LEADER).sort(), [PLAYERS[0], PLAYERS[2]].sort());

  const repeated = await runCommand(LEADER, 'kick', { raid_id: eventId, usuario: target });
  assert.match(repeated.replies.at(-1).content, /no está en este raid/);
});

test('la asistencia guarda quién faltó y solo puede registrarla el líder', async () => {
  const { eventId, slots: [{ slotId }] } = await publishRaid();
  for (const playerId of PLAYERS.slice(0, 2)) await press(playerId, eventId, 'join', [slotId]);
  await runCommand(LEADER, 'close', { raid_id: eventId });

  const denied = await press(PLAYERS[0], eventId, 'attpick', [PLAYERS[1]]);
  assert.match(denied.replies.at(-1).content, /Solo el líder/);
  assert.deepEqual((await loadRaid()).attendance?.absent ?? [], []);

  const picked = await press(LEADER, eventId, 'attpick', [PLAYERS[1]]);
  assert.match(picked.replies.at(-1).content, /\*\*1\*\* asistieron · \*\*1\*\* no asistieron/);
  assert.deepEqual(absentees(await loadRaid()), [PLAYERS[1]]);

  const done = await press(LEADER, eventId, 'attdone');
  assert.match(done.replies.at(-1).content, /registrada/);
});
