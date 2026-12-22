const EconomyBalance = require('../../features/economy/infrastructure/economy-balance.model');
const EconomyContext = require('../../features/economy/infrastructure/economy-context.model');
const EconomyLogChannel = require('../../features/economy/infrastructure/economy-log-channel.model');

const JOURNAL_NAME = 'economy_scope_migrations';

const toTime = (date) => new Date(date || 0).getTime();

const keepFirst = ([first]) => ({ ...first });

const keepLatest = (documents) => ({ ...documents.toSorted((a, b) => toTime(b.setAt) - toTime(a.setAt))[0] });

const sumBalances = (documents) => {
  if (documents.some(({ balance }) => !Number.isSafeInteger(balance))) {
    throw new Error('Saldo inválido durante la migración de economía.');
  }
  const balance = Number(documents.reduce((total, document) => total + BigInt(document.balance), 0n));
  if (!Number.isSafeInteger(balance)) {
    throw new Error('El saldo consolidado excede el rango de enteros seguros.');
  }
  return {
    ...documents[0],
    balance,
    updatedAt: new Date(Math.max(...documents.map(({ updatedAt }) => toTime(updatedAt)))),
  };
};

const SPECS = [
  { model: EconomyBalance, keys: ['guildId', 'contextId', 'userId'], removed: 'channelId', merge: sumBalances },
  { model: EconomyContext, keys: ['guildId', 'slug'], removed: 'channelId', merge: keepFirst },
  { model: EconomyLogChannel, keys: ['guildId'], removed: 'sourceChannelId', merge: keepLatest },
];

const applyPlan = async (collection, journal, plan) => {
  const obsoleteIds = plan.originals
    .map(({ _id }) => _id)
    .filter((id) => String(id) !== String(plan.result._id));
  if (obsoleteIds.length > 0) await collection.deleteMany({ _id: { $in: obsoleteIds } });
  await collection.replaceOne({ _id: plan.result._id }, plan.result, { upsert: true });
  await journal.updateOne({ _id: plan._id }, { $set: { complete: true } });
};

const findPendingGroups = (collection, { keys, removed }) => collection.aggregate([
  { $match: Object.fromEntries(keys.map((key) => [key, { $type: 'string', $ne: '' }])) },
  { $group: {
    _id: Object.fromEntries(keys.map((key) => [key, `$${key}`])),
    count: { $sum: 1 },
    scoped: { $sum: { $cond: [{ $ne: [{ $type: `$${removed}` }, 'missing'] }, 1, 0] } },
  } },
  { $match: { $or: [{ count: { $gt: 1 } }, { scoped: { $gt: 0 } }] } },
]).toArray();

const createPlan = async (collection, groupId, { merge, removed }) => {
  const originals = await collection.find(groupId).sort({ _id: 1 }).toArray();
  const result = merge(originals);
  delete result[removed];
  return {
    _id: `${collection.name}:${JSON.stringify(groupId)}`,
    collection: collection.name,
    originals,
    result,
    complete: false,
  };
};

const migrateGroup = async (collection, journal, groupId, spec) => {
  const plan = await createPlan(collection, groupId, spec);
  const existing = await journal.findOne({ _id: plan._id });
  if (existing?.complete) {
    throw new Error('Se detectaron nuevos registros por canal tras migrar economía. Detén las versiones antiguas del bot.');
  }
  if (!existing) await journal.insertOne(plan);
  await applyPlan(collection, journal, existing || plan);
};

const migrateEconomyGlobalContexts = async () => {
  const journal = EconomyBalance.db.collection(JOURNAL_NAME);
  for (const spec of SPECS) {
    const { collection } = spec.model;
    const unfinished = await journal.find({ collection: collection.name, complete: false }).toArray();
    for (const plan of unfinished) await applyPlan(collection, journal, plan);
    for (const { _id } of await findPendingGroups(collection, spec)) {
      await migrateGroup(collection, journal, _id, spec);
    }
  }
};

module.exports = { migrateEconomyGlobalContexts };
