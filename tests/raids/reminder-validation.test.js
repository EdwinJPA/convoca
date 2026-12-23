const assert = require('node:assert/strict');
const { test } = require('node:test');
const { validateReminder } = require('../../src/features/raids/domain/raid-input');

const inMinutes = (minutes) => Math.floor(Date.now() / 1000) + minutes * 60;

test('un recordatorio nuevo debe caber antes del evento', () => {
  assert.equal(validateReminder('10m', inMinutes(30)), '10m');
  assert.throws(() => validateReminder('30m', inMinutes(10)), /antes de la hora del evento/);
});

test('un recordatorio que ya saltó no impide editar el resto de la raid', () => {
  const eventTimestamp = inMinutes(10);
  const previous = { reminder: '30m', eventTimestamp };
  assert.equal(validateReminder('30m', eventTimestamp, previous), '30m');
});

test('cambiar el recordatorio o la hora vuelve a validarlo', () => {
  const eventTimestamp = inMinutes(10);
  const previous = { reminder: '30m', eventTimestamp };
  assert.throws(() => validateReminder('20m', eventTimestamp, previous), /antes de la hora del evento/);
  assert.throws(() => validateReminder('30m', inMinutes(5), previous), /antes de la hora del evento/);
});
