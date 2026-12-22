const assert = require('node:assert/strict');
const { test } = require('node:test');
const { bosses } = require('../../src/features/dungeon-decoder/domain/dungeon-config');
const { data, execute } = require('../../src/features/dungeon-decoder/presentation/map.command');

const run = async (text) => {
  let reply;
  await execute({
    options: { getString: () => text },
    reply: async (payload) => { reply = payload; },
  });
  return reply;
};

const encode = (text) => Buffer.from(text, 'latin1').toString('hex').replace(/../g, '$& ');

test('/mapa muestra los jefes en orden', async () => {
  const [first, second] = Object.keys(bosses);
  const { embeds } = await run(encode(`${first}_Layer_01 ${second}_Layer_02`));
  const [summary, ...details] = embeds.map((embed) => embed.toJSON());
  assert.match(summary.description, /\*\*2\*\* jefe/);
  assert.ok(details[0].title.includes(bosses[first].name));
  assert.ok(details[1].title.includes(bosses[second].name));
});

test('/mapa responde en privado cuando no hay nada que mostrar', async () => {
  assert.match((await run('esto no es un mapa')).content, /no son válidos/);
  assert.match((await run(encode('texto sin jefes'))).content, /No se encontraron jefes/);
});

test('la longitud admitida no supera el límite de Discord', () => {
  assert.equal(data.toJSON().options[0].max_length, 6000);
});
