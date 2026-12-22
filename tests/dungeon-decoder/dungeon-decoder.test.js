const assert = require('node:assert');
const { test } = require('node:test');

const DungeonDecoder = require('../../src/features/dungeon-decoder/domain/dungeon-decoder');
const { bosses } = require('../../src/features/dungeon-decoder/domain/dungeon-config');
const { cleanText } = require('../../src/features/dungeon-decoder/domain/text-decoder');

const decodeLegacy = (text) => {
  const cleanedText = cleanText(text.toLowerCase());
  const out = [];
  Object.keys(bosses).forEach((boss) => {
    const regex = new RegExp(`${boss}.*?layer(\\d{1,2})`, 'gi');
    let match;
    while ((match = regex.exec(cleanedText)) !== null) {
      out.push({
        name: bosses[boss].name,
        position: match.index,
        layer: parseInt(match[1], 10),
        color: bosses[boss][parseInt(match[1], 10)],
        bossKey: boss,
      });
    }
  });
  return out.sort((a, b) => (a.position || 0) - (b.position || 0));
};

const toHex = (text) => Buffer.from(text, 'latin1').toString('hex');

const cases = [
  ['un jefe', 'construct layer7'],
  ['dos jefes en orden', 'construct layer7 archmage layer9'],
  ['el mismo jefe repetido', 'priest layer6 priest layer8'],
  ['ruido entre jefe y capa', 'construct xxx yyy zzz layer8'],
  ['jefe sin capa detrás', 'construct sin nada mas'],
  ['capa suelta sin jefe', 'layer7 layer8'],
  ['texto sin jefes', 'aqui no hay nada relevante 1234'],
  ['capa de dos dígitos', 'knightcaptain layer10'],
  ['todos los jefes seguidos', Object.keys(bosses).map((b, i) => `${b} layer${(i % 4) + 6}`).join(' ')],
];

for (const [nombre, text] of cases) {
  test(nombre, () => {
    assert.deepStrictEqual(DungeonDecoder.decode(toHex(text)), decodeLegacy(text));
  });
}

test('devuelve nombre, capa y color del jefe', () => {
  const [firstBlock] = DungeonDecoder.decode(toHex('construct layer7'));
  assert.strictEqual(firstBlock.name, bosses.construct.name);
  assert.strictEqual(firstBlock.layer, 7);
  assert.strictEqual(firstBlock.color, bosses.construct[7]);
  assert.strictEqual(firstBlock.bossKey, 'construct');
});

test('ordena los jefes por su posición en el texto', () => {
  const res = DungeonDecoder.decode(toHex('archmage layer6 construct layer7'));
  assert.deepStrictEqual(res.map((b) => b.bossKey), ['archmage', 'construct']);
});

test('acepta una entrada hexadecimal normal', () => {
  assert.strictEqual(DungeonDecoder.isValidHexData(toHex('construct layer7')), true);
});

test('rechaza una entrada por encima del máximo', () => {
  const gigante = 'ab'.repeat(DungeonDecoder.MAX_HEX_LENGTH);
  assert.strictEqual(DungeonDecoder.isValidHexData(gigante), false);
});

test('el tope no invalida una entrada justo por debajo', () => {
  const exactFit = 'ab'.repeat(DungeonDecoder.MAX_HEX_LENGTH / 2);
  assert.strictEqual(exactFit.length, DungeonDecoder.MAX_HEX_LENGTH);
  assert.strictEqual(DungeonDecoder.isValidHexData(exactFit), true);
});

test('sigue rechazando lo que no es hexadecimal', () => {
  assert.strictEqual(DungeonDecoder.isValidHexData('zzzzzzzzzz'), false);
  assert.strictEqual(DungeonDecoder.isValidHexData('abc'), false);
  assert.strictEqual(DungeonDecoder.isValidHexData(''), false);
});

test('un texto largo sin capas no se dispara en tiempo', () => {
  const text = `${'construct '.repeat(3000)}fin`;
  const start = Date.now();
  DungeonDecoder.decode(toHex(text));
  const ms = Date.now() - start;
  assert.ok(ms < 1000, `tardó ${ms}ms`);
});
