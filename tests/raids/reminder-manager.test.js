const assert = require('node:assert/strict');
const { after, afterEach, mock, test } = require('node:test');
const RaidEvent = require('../../src/features/raids/infrastructure/raid-event.model');
const reminders = require('../../src/features/raids/application/reminder-manager');
const { client } = require('../../src/shared/discord/client');
const limiter = require('../../src/shared/discord/notification-limiter');

const HOUR_MS = 3_600_000;

const createRaid = (overrides = {}) => ({
  eventId: 'REM234',
  guildId: '100000000000000000',
  channelId: '400000000000000001',
  templateName: 'Avalon',
  title: 'Avalon',
  leaderId: '1',
  reminder: '10m',
  eventTimestamp: Math.floor((Date.now() + HOUR_MS) / 1000),
  status: 'active',
  ...overrides,
});

const flush = async () => {
  for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setImmediate(resolve));
};

afterEach(() => {
  reminders.clearAllReminders();
  mock.timers.reset();
  mock.restoreAll();
});
after(() => client.destroy());

test('solo programa recordatorios válidos, futuros y de raids activos', () => {
  assert.ok(reminders.rescheduleRaidReminder(createRaid()));
  const invalid = [
    { status: 'closed' },
    { reminder: null },
    { reminder: 'pronto' },
    { reminder: '2h' },
  ];
  for (const overrides of invalid) {
    assert.equal(reminders.rescheduleRaidReminder(createRaid(overrides)), null);
    assert.equal(reminders.getActiveReminders().size, 0);
  }
});

test('al vencer publica el aviso y escribe al líder y a los inscritos', async () => {
  const published = [];
  const written = [];
  mock.method(client.channels.cache, 'get', () => ({ send: async (payload) => { published.push(payload); } }));
  mock.method(client.users, 'fetch', async (id) => ({ id, send: async () => { written.push(id); } }));
  mock.method(RaidEvent, 'findOne', async () => ({
    stateVersion: 2,
    leaderId: '1',
    slots: [{ slotId: 'a', users: [{ userId: '2' }] }],
    looters: { max: 0, users: [] },
  }));
  mock.timers.enable({ apis: ['setTimeout'] });
  reminders.rescheduleRaidReminder(createRaid());
  mock.timers.tick(HOUR_MS);
  for (let step = 0; step < 4; step += 1) {
    await flush();
    mock.timers.tick(250);
  }
  await limiter.enqueueDmBatch('100000000000000000', async () => {});
  await flush();
  assert.equal(published.length, 1);
  assert.deepEqual(written.sort(), ['1', '2']);
  assert.equal(reminders.getActiveReminders().size, 0);
});
