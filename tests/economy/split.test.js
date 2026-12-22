const assert = require('node:assert/strict');
const { test } = require('node:test');
const { execute } = require('../../src/features/economy/presentation/split.command');

const split = async ({ total, players, tax = null }) => {
  let reply;
  await execute({
    options: {
      getString: () => 'Avalon',
      getInteger: (name) => ({ cantidad_total: total, jugadores: players })[name],
      getNumber: () => tax,
    },
    deferReply: async () => {},
    editReply: async (payload) => { reply = payload; },
  });
  const { fields } = reply.embeds[0].toJSON();
  return (name) => fields.find((field) => field.name.includes(name))?.value.replace(/\D/g, '');
};

test('reparte en partes iguales e informa del resto', async () => {
  const read = await split({ total: 1000, players: 3 });
  assert.equal(read('Por Jugador'), '333');
  assert.equal(read('Resto'), '1');
  assert.equal(read('Impuesto'), undefined);
});

test('descuenta el impuesto antes de repartir', async () => {
  const read = await split({ total: 1000, players: 2, tax: 10 });
  assert.equal(read('Cantidad Neta'), '900');
  assert.equal(read('Por Jugador'), '450');
  assert.equal(read('Resto'), undefined);
});
