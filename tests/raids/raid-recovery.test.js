const assert = require('node:assert/strict');
const { after, afterEach, mock, test } = require('node:test');
const RaidEvent = require('../../src/features/raids/infrastructure/raid-event.model');
const raidRegistry = require('../../src/features/raids/application/raid-registry');
const { clearAllReminders, getActiveReminders } = require('../../src/features/raids/application/reminder-manager');
const { closeExpiredRaids, recoverActiveRaids } = require('../../src/features/raids/application/raid-recovery');
const { client: discordClient } = require('../../src/shared/discord/client');

const nowSeconds = () => Math.floor(Date.now() / 1000);

const createRaid = (overrides = {}) => new RaidEvent({
  eventId: 'ABC234',
  guildId: 'guild',
  channelId: 'channel',
  messageId: 'message',
  templateName: 'Avalon',
  title: 'Avalon',
  leaderId: 'leader',
  eventTimestamp: nowSeconds() + 3600,
  time: '20:00',
  stateVersion: 2,
  status: 'active',
  ...overrides,
});

const createClient = (message) => ({
  guilds: { cache: new Map() },
  channels: { fetch: async () => ({ messages: { fetch: async () => message } }) },
});

const createMessage = () => {
  const edits = [];
  const message = { id: 'message', attachments: new Map(), edits };
  message.edit = async (payload) => { edits.push(payload); return message; };
  return message;
};

const useRaids = (...raids) => {
  const closed = [];
  mock.method(RaidEvent, 'find', async () => raids);
  mock.method(RaidEvent, 'findOneAndUpdate', async ({ eventId }) => { closed.push(eventId); });
  return closed;
};

afterEach(() => {
  raidRegistry.unregister('ABC234');
  clearAllReminders();
  mock.restoreAll();
});
after(() => discordClient.destroy());

test('un raid vigente recupera su mensaje y su recordatorio', async () => {
  const message = createMessage();
  const closed = useRaids(createRaid({ reminder: '10m' }));
  const summary = await recoverActiveRaids(createClient(message));
  assert.equal(summary.reattached, 1);
  assert.equal(summary.reminders, 1);
  assert.equal(message.edits.length, 1);
  assert.deepEqual(closed, []);
  assert.ok(raidRegistry.getByRaidId('ABC234'));
  assert.equal(getActiveReminders().size, 1);
});

test('un raid caducado se cierra y su mensaje queda sellado', async () => {
  const message = createMessage();
  const closed = useRaids(createRaid({ eventTimestamp: nowSeconds() - 3 * 3600 }));
  const summary = await recoverActiveRaids(createClient(message));
  assert.equal(summary.expired, 1);
  assert.deepEqual(closed, ['ABC234']);
  assert.match(message.edits[0].embeds[0].data.title, /FINALIZADO/);
  assert.equal(raidRegistry.getByRaidId('ABC234'), null);
});

test('un raid sin mensaje se cierra', async () => {
  const closed = useRaids(createRaid());
  const summary = await recoverActiveRaids(createClient(null));
  assert.equal(summary.reattached, 0);
  assert.deepEqual(closed, ['ABC234']);
});

test('un raid que falla no impide recuperar el siguiente', async () => {
  const broken = createRaid({ eventId: 'BAD234', status: 'started' });
  broken.save = async () => { throw new Error('fallo simulado'); };
  useRaids(broken, createRaid());
  const summary = await recoverActiveRaids(createClient(createMessage()));
  assert.equal(summary.reattached, 1);
});

test('la limpieza periódica solo cierra los caducados', async () => {
  const closed = useRaids(
    createRaid(),
    createRaid({ eventId: 'OLD234', eventTimestamp: nowSeconds() - 3 * 3600 }),
  );
  assert.equal(await closeExpiredRaids(createClient(createMessage())), 1);
  assert.deepEqual(closed, ['OLD234']);
});
