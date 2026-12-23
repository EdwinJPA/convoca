const assert = require('node:assert/strict');
const { test } = require('node:test');
const { formatNumber, pluralize } = require('../../src/shared/format');

test('separa los miles igual en todos los comandos', () => {
  assert.equal(formatNumber(12500000), '12.500.000');
});

test('usa el singular solo con una unidad', () => {
  assert.equal(pluralize(1, 'arma', 'armas'), '1 arma');
  assert.equal(pluralize(0, 'arma', 'armas'), '0 armas');
  assert.equal(pluralize(3, 'arma', 'armas'), '3 armas');
});
