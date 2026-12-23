const assert = require('node:assert');
const { after, test } = require('node:test');
const mongoose = require('mongoose');
const EconomyBalance = require('../../src/features/economy/infrastructure/economy-balance.model');
const EconomyTransaction = require('../../src/features/economy/infrastructure/economy-transaction.model');

const originals = {
  startSession: mongoose.startSession,
  findOneAndUpdate: EconomyBalance.findOneAndUpdate,
  create: EconomyTransaction.create,
};

test('los movimientos usan transacciones y toleran servidores que no las admiten', async () => {
  const fakeSession = {
    ended: false,
    async withTransaction(work) { await work(); },
    async endSession() { this.ended = true; },
  };
  let balanceOptions;
  let transactionOptions;
  mongoose.startSession = async () => fakeSession;
  EconomyBalance.findOneAndUpdate = async (filter, _update, options) => {
    assert.deepStrictEqual(filter, { guildId: 'guild', contextId: 'avalonianas', userId: 'user', balance: { $gte: 0, $lte: Number.MAX_SAFE_INTEGER - _update.$inc.balance } });
    balanceOptions = options;
    if (10 > filter.balance.$lte) { const error = new Error('duplicate'); error.code = 11000; throw error; }
    return { balance: 10 };
  };
  EconomyTransaction.create = async (docs, options) => {
    assert.ok(Array.isArray(docs));
    assert.strictEqual(docs[0].contextId, 'avalonianas');
    assert.equal(docs[0].channelId, undefined);
    transactionOptions = options;
  };

  const { addMoney } = require('../../src/features/economy/application/economy-service');
  const result = await addMoney({
    guildId: 'guild', contextId: 'avalonianas', userId: 'user', executorId: 'admin', amount: 5,
  });
  assert.deepStrictEqual(result, { previousBalance: 10, newBalance: 15 });
  assert.strictEqual(balanceOptions.session, fakeSession);
  assert.strictEqual(transactionOptions.session, fakeSession);
  assert.strictEqual(fakeSession.ended, true);

  const standaloneSession = {
    ended: false,
    async withTransaction() {
      const error = new Error('Transaction numbers are only allowed on a replica set member or mongos');
      error.code = 20;
      throw error;
    },
    async endSession() { this.ended = true; },
  };
  mongoose.startSession = async () => standaloneSession;
  const standaloneResult = await addMoney({
    guildId: 'guild', contextId: 'avalonianas', userId: 'user', executorId: 'admin', amount: 5,
  });
  assert.deepStrictEqual(standaloneResult, { previousBalance: 10, newBalance: 15 });
  assert.deepStrictEqual(balanceOptions, { upsert: true, returnDocument: 'before' });
  assert.equal(transactionOptions, undefined);
  assert.strictEqual(standaloneSession.ended, true);
  await assert.rejects(
    require('../../src/features/economy/application/economy-service').addMoney({
      guildId: 'guild', contextId: 'avalonianas', userId: 'user', executorId: 'admin', amount: Number.MAX_SAFE_INTEGER + 1,
    })
  );
  await assert.rejects(
    require('../../src/features/economy/application/economy-service').addMoney({
      guildId: 'guild', contextId: 'avalonianas', userId: 'user', executorId: 'admin', amount: Number.MAX_SAFE_INTEGER,
    }),
    /deuda excede el límite/i,
  );
});

after(() => {
  mongoose.startSession = originals.startSession;
  EconomyBalance.findOneAndUpdate = originals.findOneAndUpdate;
  EconomyTransaction.create = originals.create;
});
