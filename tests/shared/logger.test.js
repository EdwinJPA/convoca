const assert = require('node:assert/strict');
const { afterEach, mock, test } = require('node:test');
const { createLogger } = require('../../src/shared/logger');

const previousLevel = process.env.LOG_LEVEL;

afterEach(() => {
  mock.restoreAll();
  if (previousLevel === undefined) delete process.env.LOG_LEVEL;
  else process.env.LOG_LEVEL = previousLevel;
});

const capture = (level) => {
  process.env.LOG_LEVEL = level;
  const output = [];
  mock.method(console, 'log', (line) => { output.push(['out', line]); });
  mock.method(console, 'error', (line) => { output.push(['err', line]); });
  const logger = createLogger('prueba');
  for (const name of ['debug', 'info', 'warn', 'error']) logger[name](`mensaje ${name}`);
  return output;
};

test('separa la salida normal de los errores e indica nivel y origen', () => {
  const output = capture('debug');
  assert.deepEqual(output.map(([stream]) => stream), ['out', 'out', 'err', 'err']);
  assert.match(output[1][1], /^\d{4}-.+Z INFO {2}\[prueba\] mensaje info$/);
});

test('LOG_LEVEL filtra los niveles inferiores y un valor inválido usa info', () => {
  assert.equal(capture('error').length, 1);
  assert.equal(capture('silent').length, 0);
  assert.equal(capture('cualquiera').length, 3);
});
