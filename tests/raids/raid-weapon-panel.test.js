const assert = require('node:assert');
const { test } = require('node:test');

const { buildOverviewPanel } = require('../../src/features/raids/presentation/raid-overview-panel');
const { buildGroupPanel } = require('../../src/features/raids/presentation/raid-group-panel');

const EMOJI = '1543135270474620968';
const ZWSP = '​';

const makeTemplate = (groupTotal, weapons = 1, nombre = 'Falce de cristal') => ({
  title: 'T',
  weapons: Object.fromEntries(
    Array.from({ length: groupTotal }, (_, g) => [
      `group_${g}`,
      {
        displayName: `Grupo numero ${g}`,
        defaultEmoji: EMOJI,
        max_players: weapons,
        data: Array.from({ length: weapons }, (_, w) => ({
          name: `${nombre} ${w}`,
          units: 1,
          emoji: EMOJI,
        })),
      },
    ]),
  ),
});

const listFields = (embed, title) => {
  const json = embed.toJSON();
  const start = (json.fields || []).findIndex((f) => f.name.startsWith(title));
  assert.notStrictEqual(start, -1, `no hay ningún campo "${title}"`);
  const fields = [json.fields[start]];
  for (let i = start + 1; i < json.fields.length && json.fields[i].name === ZWSP; i++) {
    fields.push(json.fields[i]);
  }
  return fields;
};

const listLines = (embed, title) =>
  listFields(embed, title).flatMap((f) => f.value.split('\n'));

const overviewLines = (embed) => (embed.toJSON().description || '').split('\n');

for (const groupTotal of [1, 5, 11, 20, 25]) {
  test(`${groupTotal} grupo(s): aparecen los ${groupTotal}`, () => {
    const { embeds } = buildOverviewPanel(makeTemplate(groupTotal), {}, 'p1');
    const headings = overviewLines(embeds[0]).filter((l) => /^[✅🚫] /u.test(l));
    assert.strictEqual(headings.length, groupTotal);
    for (let g = 0; g < groupTotal; g++) {
      assert.ok(
        headings.some((l) => l.includes(`**Grupo numero ${g}**`)),
        `falta el grupo ${g}`,
      );
    }
  });
}

test('la lista de grupos va en la descripción, no repartida en campos', () => {
  const json = buildOverviewPanel(makeTemplate(11), {}, 'p1').embeds[0].toJSON();
  assert.ok(json.description.includes('**Grupos (capacidad total: 11)**'));
  assert.ok(!(json.fields || []).some((f) => f.name === ZWSP), 'hay campos de continuación');
});

test('sin ningún grupo separado del resto por un campo', () => {
  for (const groupTotal of [11, 20, 25]) {
    const json = buildOverviewPanel(makeTemplate(groupTotal), {}, 'p1').embeds[0].toJSON();
    const inDescription = (json.description.match(/^[✅🚫] /gmu) || []).length;
    assert.strictEqual(inDescription, groupTotal, `con ${groupTotal} grupos solo se ven ${inDescription}`);
  }
});

test('la descripción no supera los 4096 caracteres', () => {
  for (const groupTotal of [25, 60]) {
    const json = buildOverviewPanel(makeTemplate(groupTotal, 3), {}, 'p1').embeds[0].toJSON();
    assert.ok(json.description.length <= 4096, `${groupTotal} grupos -> ${json.description.length}`);
  }
});

test('ningún campo supera los 1024 caracteres', () => {
  const { embeds } = buildOverviewPanel(makeTemplate(25, 3), {}, 'p1');
  for (const field of embeds[0].toJSON().fields || []) {
    assert.ok(field.value.length <= 1024, `campo "${field.name}" con ${field.value.length}`);
  }
});

test('el embed entero cabe en 6000 caracteres', () => {
  const json = buildOverviewPanel(makeTemplate(25, 5), {}, 'p1').embeds[0].toJSON();
  const total =
    (json.title || '').length +
    (json.description || '').length +
    (json.fields || []).reduce((total, f) => total + f.name.length + f.value.length, 0);
  assert.ok(total <= 6000, `total ${total}`);
});

test('no se superan los 25 campos', () => {
  const json = buildOverviewPanel(makeTemplate(25, 5), {}, 'p1').embeds[0].toJSON();
  assert.ok((json.fields || []).length <= 25, `${(json.fields || []).length} campos`);
});

test('nunca se parte una etiqueta de emoji por la mitad', () => {
  const json = buildOverviewPanel(makeTemplate(60, 3), {}, 'p1').embeds[0].toJSON();
  const texts = [json.description, ...(json.fields || []).map((f) => f.value)];
  for (const text of texts) {
    const openGroups = (text.match(/<:/g) || []).length;
    const closedGroups = (text.match(/:\d{17,20}>/g) || []).length;
    assert.strictEqual(openGroups, closedGroups, 'etiquetas de emoji descuadradas');
  }
});

test('un template desmedido avisa de cuántos grupos faltan', () => {
  const template = makeTemplate(60, 4, 'Arma con un nombre bien largo para gastar sitio');
  const { description } = buildOverviewPanel(template, {}, 'p1').embeds[0].toJSON();
  assert.match(description, /…y \d+ más/);
});

test('si caben todos no aparece ningún aviso de recorte', () => {
  const { description } = buildOverviewPanel(makeTemplate(25), {}, 'p1').embeds[0].toJSON();
  assert.ok(!description.includes('…y '), 'avisa de un recorte que no ha hecho');
});

for (const weapons of [1, 10, 25]) {
  test(`${weapons} arma(s): aparecen las ${weapons}`, () => {
    const template = makeTemplate(1, weapons, 'Arma con un nombre bien largo para gastar sitio');
    const { embeds } = buildGroupPanel(template, {}, 'p1', 'group_0');
    const lineTexts = listLines(embeds[0], 'Armas').filter((l) => l.includes('`#'));
    assert.strictEqual(lineTexts.length, weapons);
  });
}

test('el panel de grupo tampoco supera los 1024 por campo', () => {
  const template = makeTemplate(1, 25, 'Arma con un nombre bien largo para gastar sitio');
  for (const field of buildGroupPanel(template, {}, 'p1', 'group_0').embeds[0].toJSON().fields) {
    assert.ok(field.value.length <= 1024, `campo "${field.name}" con ${field.value.length}`);
  }
});

test('un template sin grupos no revienta', () => {
  const { embeds } = buildOverviewPanel({ title: 'T', weapons: {} }, {}, 'p1');
  assert.match(embeds[0].toJSON().description, /no tiene grupos/);
});

test('un grupo sin armas no revienta', () => {
  const template = { title: 'T', weapons: { group_0: { displayName: 'G', defaultEmoji: EMOJI, data: [] } } };
  const fields = listFields(buildGroupPanel(template, {}, 'p1', 'group_0').embeds[0], 'Armas');
  assert.strictEqual(fields.length, 1);
  assert.match(fields[0].value, /Sin armas/);
});
