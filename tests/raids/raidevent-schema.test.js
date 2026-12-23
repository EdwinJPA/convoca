const assert = require('node:assert/strict');
const { test } = require('node:test');
const RaidEvent = require('../../src/features/raids/infrastructure/raid-event.model');
const { buildInitialState, joinSlot } = require('../../src/features/raids/domain/raid-state');

test('el modelo de raid admite todas las fases y rechaza estados desconocidos', async () => {
  const template = {
    weapons: {
      group_1: {
        displayName: 'DPS',
        defaultEmoji: '111',
        max_players: 3,
        data: [
          { name: 'Daga doble', label: 'Daga doble (A)', units: 3, emoji: '1', url: 'https://a' },
          { name: 'Daga doble', label: 'Daga doble (B)', units: 3, emoji: '1', url: 'https://b' },
          { name: 'Daga doble', label: 'Daga doble (C)', units: 3, emoji: '1', url: 'https://c' },
        ],
      },
    },
  };

  const initial = buildInitialState({ template, leaderId: '123', lootersMax: 2 });
  joinSlot(initial, 'group_1~0', { userId: '999', username: 'tester' });

  const doc = new RaidEvent({
    eventId: 'ABC123',
    guildId: 'g1',
    channelId: 'c1',
    templateName: 'Test',
    title: 'Raid de prueba',
    description: 'desc',
    time: '17:00',
    eventTimestamp: Math.floor(Date.now() / 1000) + 3600,
    leaderId: '123',
    stateVersion: 2,
    groups: initial.groups,
    slots: initial.slots,
    waitlist: [],
    cannotGo: [],
    looters: initial.looters,
    fullNotificationSent: false,
    disabledWeapons: [],
    status: 'active',
  });

  await assert.doesNotReject(doc.validate());

  Object.assign(doc, { status: 'started', startedBy: '123', startedAt: new Date() });
  await assert.doesNotReject(doc.validate());

  Object.assign(doc, { status: 'closed', closedBy: '123', closedAt: doc.startedAt });
  await assert.doesNotReject(doc.validate());

  doc.status = 'desconocido';
  await assert.rejects(doc.validate(), ({ errors }) => Boolean(errors.status));
});
