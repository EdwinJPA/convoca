const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const { resolveMentionableRoles } = require('../../src/features/raids/application/raid-roles');
const { safeInteractionUpdate } = require('../../src/features/raids/presentation/raid-confirm-helpers');
const { installProcessGuards } = require('../../src/app/process-guards');

const fakeGuild = (ids) => ({
roles: { cache: new Map(ids.map((id) => [id, { id, name: `rol-${id}` }])) },
});

test('separa los roles vivos de los borrados', () => {
  const { valid, missing } = resolveMentionableRoles(fakeGuild(['1', '3']), ['1', '2', '3']);
  assert.deepStrictEqual(valid, ['1', '3']);
  assert.deepStrictEqual(missing, ['2']);
});

test('sin roles devuelve dos listas vacías', () => {
  const { valid, missing } = resolveMentionableRoles(fakeGuild([]), []);
  assert.deepStrictEqual(valid, []);
  assert.deepStrictEqual(missing, []);
});

test('un guild sin caché de roles no lanza', () => {
  const { valid, missing } = resolveMentionableRoles(undefined, ['1']);
  assert.deepStrictEqual(valid, []);
  assert.deepStrictEqual(missing, ['1']);
});

test('una lista nula no lanza', () => {
  const { valid, missing } = resolveMentionableRoles(fakeGuild(['1']), null);
  assert.deepStrictEqual(valid, []);
  assert.deepStrictEqual(missing, []);
});

test('devuelve true cuando la actualización funciona', async () => {
  let received = null;
  const ok = await safeInteractionUpdate({ update: async (p) => { received = p; } }, { content: 'x' });
  assert.strictEqual(ok, true);
  assert.deepStrictEqual(received, { content: 'x' });
});

test('una confirmación diferida edita la respuesta sin reconocerla dos veces', async () => {
  let received = null;
  let updates = 0;
  const ok = await safeInteractionUpdate({
    deferred: true,
    editReply: async (payload) => { received = payload; },
    update: async () => { updates += 1; },
  }, { content: 'terminado' });
  assert.strictEqual(ok, true);
  assert.strictEqual(updates, 0);
  assert.deepStrictEqual(received, { content: 'terminado' });
});

test('token caducado (10062) devuelve false en vez de lanzar', async () => {
  const error = Object.assign(new Error('Unknown interaction'), { code: 10062 });
  const ok = await safeInteractionUpdate({ update: async () => { throw error; } }, { content: 'x' });
  assert.strictEqual(ok, false);
});

test('interacción ya respondida (40060) devuelve false en vez de lanzar', async () => {
  const error = Object.assign(new Error('Already acknowledged'), { code: 40060 });
  const ok = await safeInteractionUpdate({ update: async () => { throw error; } }, { content: 'x' });
  assert.strictEqual(ok, false);
});

installProcessGuards();

test('installProcessGuards registra los dos guardas', () => {
  assert.ok(process.listenerCount('unhandledRejection') > 0, 'falta unhandledRejection');
  assert.ok(process.listenerCount('uncaughtException') > 0, 'falta uncaughtException');
});

test('llamarlo dos veces no duplica los listeners', () => {
  const before = process.listenerCount('unhandledRejection');
  installProcessGuards();
  assert.strictEqual(process.listenerCount('unhandledRejection'), before);
});

test('una promesa rechazada sin capturar no termina el proceso', () => {
  const guards = JSON.stringify(require.resolve('../../src/app/process-guards'));
  const script = `
    require(${guards}).installProcessGuards();
    Promise.reject(new Error('fallo simulado'));
    setTimeout(() => { console.log('sigue activo'); process.exit(0); }, 50);
  `;
  const { status, stdout, stderr } = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8' });
  assert.equal(status, 0);
  assert.match(stdout, /sigue activo/);
  assert.match(stderr, /fallo simulado/);
});

const guardsMock = { __listeners: {}, on(evt, fn) { this.__listeners[evt] = fn; } };
installProcessGuards(guardsMock);

test('el cliente de Discord queda enganchado a error, shardError e invalidated', () => {
  for (const evt of ['error', 'shardError', 'shardDisconnect', 'invalidated']) {
    assert.ok(typeof guardsMock.__listeners[evt] === 'function', `falta el listener ${evt}`);
  }
});
