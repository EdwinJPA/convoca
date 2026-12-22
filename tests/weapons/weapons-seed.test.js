const assert = require('node:assert');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

const { buildWeaponSeedOps, loadKnownEmojiIds } = require('../../src/features/weapons/application/weapon-service');
const load = (file) => JSON.parse(fs.readFileSync(path.join(__dirname, '../../src/features/weapons/data', file), 'utf8'));

const smallCatalog = {
  weapons: {
    sword: {
      displayName: 'Espadas',
      defaultEmoji: '111',
      data: [
        { name: 'Espada', units: 1, image: '', emoji: '111' },
        { name: 'Claymore', units: 2, image: 'https://x/y.png', emoji: '222' },
      ],
    },
  },
};

test('una operación por arma, upsert por emojiId', () => {
  const { ops, emojiIds } = buildWeaponSeedOps(smallCatalog);
  assert.strictEqual(ops.length, 2);
  assert.deepStrictEqual(emojiIds, ['111', '222']);
  for (const op of ops) {
    assert.strictEqual(op.updateOne.upsert, true);
    assert.ok(op.updateOne.filter.emojiId);
  }
});

test('el update solo lleva $setOnInsert: un arma existente no se toca', () => {
  const { ops } = buildWeaponSeedOps(smallCatalog);
  for (const op of ops) {
    const keys = Object.keys(op.updateOne.update);
    assert.deepStrictEqual(keys, ['$setOnInsert'], `no debe haber $set: ${keys.join(', ')}`);
  }
});

test('el documento insertado trae todos los campos del catálogo', () => {
  const { ops } = buildWeaponSeedOps(smallCatalog);
  const doc = ops[1].updateOne.update.$setOnInsert;
  assert.strictEqual(doc.emojiId, '222');
  assert.strictEqual(doc.name, 'Claymore');
  assert.strictEqual(doc.category, 'sword');
  assert.strictEqual(doc.categoryDisplayName, 'Espadas');
  assert.strictEqual(doc.categoryDefaultEmoji, '111');
  assert.strictEqual(doc.image, 'https://x/y.png');
  assert.strictEqual(doc.sendBuildToPrivate, true);
  assert.strictEqual(doc.isActive, true);
});

test('rechaza un emojiId repetido', () => {
  assert.throws(
    () =>
      buildWeaponSeedOps({
        weapons: { a: { displayName: 'A', defaultEmoji: '1', data: [
          { name: 'x', emoji: '1' }, { name: 'y', emoji: '1' } ] } },
      }),
    /repetido/,
  );
});

test('rechaza un arma sin emoji o sin nombre', () => {
  const base = (data) => ({ weapons: { a: { displayName: 'A', defaultEmoji: '1', data } } });
  assert.throws(() => buildWeaponSeedOps(base([{ name: 'x' }])), /incompleta/);
  assert.throws(() => buildWeaponSeedOps(base([{ emoji: '1' }])), /incompleta/);
});

test('rechaza una categoría sin displayName o defaultEmoji', () => {
  assert.throws(() => buildWeaponSeedOps({ weapons: { a: { data: [] } } }), /displayName/);
});

test('rechaza un catálogo vacío', () => {
  assert.throws(() => buildWeaponSeedOps({ weapons: {} }), /vacío/);
});

for (const file of ['weapons.json', 'weapons_dev.json']) {
  test(`${file}: genera 136 inserciones con IDs únicos`, () => {
    const { ops, emojiIds } = buildWeaponSeedOps(load(file));
    assert.strictEqual(ops.length, 136);
    assert.strictEqual(new Set(emojiIds).size, 136);
  });
}

test('los dos catálogos no comparten ningún emojiId', () => {
  const prod = buildWeaponSeedOps(load('weapons.json')).emojiIds;
  const dev = new Set(buildWeaponSeedOps(load('weapons_dev.json')).emojiIds);
  const shared = prod.filter((id) => dev.has(id));
  assert.deepStrictEqual(shared, []);
});

test('la lista de emojiIds conocidos une prod y dev', () => {
  const knownIds = loadKnownEmojiIds();
  const prod = buildWeaponSeedOps(load('weapons.json')).emojiIds;
  const dev = buildWeaponSeedOps(load('weapons_dev.json')).emojiIds;

  assert.ok(knownIds instanceof Set);
  assert.strictEqual(knownIds.size, prod.length + dev.length);
  for (const id of [...prod, ...dev]) {
    assert.ok(knownIds.has(id), `falta ${id} entre los conocidos`);
  }
});

test('un emojiId que no está en ningún catálogo se considera obsoleto', () => {
  assert.strictEqual(loadKnownEmojiIds().has('000000000000000000'), false);
});
