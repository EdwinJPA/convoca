const assert = require('node:assert/strict');
const { afterEach, mock, test } = require('node:test');
const registration = require('../../src/features/registration/application/registration-service');
const scheduler = require('../../src/features/registration/application/registration-scheduler');

const client = { guilds: { cache: new Map() } };

afterEach(() => {
  scheduler.stopDailyRegistrationCheck();
  mock.restoreAll();
});

test('se ejecuta cada día a la 01:00 de Colombia, sea cual sea la zona del servidor', () => {
  const job = scheduler.startDailyRegistrationCheck(client);
  const cases = [
    ['2026-10-17T05:59:59.000Z', '2026-10-17T06:00:00.000Z'],
    ['2026-10-17T06:00:00.000Z', '2026-10-18T06:00:00.000Z'],
    ['2026-12-31T23:00:00.000Z', '2027-01-01T06:00:00.000Z'],
  ];
  for (const [from, expected] of cases) {
    assert.equal(job.nextRun(new Date(from)).toISOString(), expected);
  }
});

test('iniciar dos veces no duplica la tarea y detenerla permite reprogramarla', () => {
  const job = scheduler.startDailyRegistrationCheck(client);
  assert.equal(scheduler.startDailyRegistrationCheck(client), job);
  scheduler.stopDailyRegistrationCheck();
  assert.equal(job.isStopped(), true);
  assert.notEqual(scheduler.startDailyRegistrationCheck(client), job);
});

test('las revisiones superpuestas comparten la misma ejecución', async () => {
  let release;
  const sweep = mock.method(registration, 'sweepAllRegistrations', () => new Promise((resolve) => { release = resolve; }));
  const first = scheduler.runDailyRegistrationCheck(client);
  assert.equal(scheduler.runDailyRegistrationCheck(client), first);
  release(25);
  assert.equal(await first, 25);
  assert.equal(sweep.mock.callCount(), 1);
});

test('un fallo no impide la revisión del día siguiente', async () => {
  const sweep = mock.method(registration, 'sweepAllRegistrations', async () => { throw new Error('fallo simulado'); });
  assert.equal(await scheduler.runDailyRegistrationCheck(client), 0);
  sweep.mock.mockImplementation(async () => 12);
  assert.equal(await scheduler.runDailyRegistrationCheck(client), 12);
});
