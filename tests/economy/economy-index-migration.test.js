const assert = require('node:assert/strict');
const migration = require('../../src/database/migrations/economy-global-contexts');
const originalMigration = migration.migrateEconomyGlobalContexts;
const events = [];
migration.migrateEconomyGlobalContexts = async () => events.push('migrate:economy');
const { ensureCollections } = require('../../src/database/bootstrap');
const EconomyBalance = require('../../src/features/economy/infrastructure/economy-balance.model');
const EconomyContext = require('../../src/features/economy/infrastructure/economy-context.model');
const EconomyLogChannel = require('../../src/features/economy/infrastructure/economy-log-channel.model');
const EconomyTransaction = require('../../src/features/economy/infrastructure/economy-transaction.model');

const models = [
  '../../src/features/servers/infrastructure/server.model',
  '../../src/features/templates/infrastructure/template.model',
  '../../src/features/permissions/infrastructure/authorized-role.model',
  '../../src/features/raids/infrastructure/raid-event.model',
  '../../src/features/weapons/infrastructure/weapon.model',
  '../../src/features/notifications/infrastructure/notify-event.model',
  '../../src/features/economy/infrastructure/economy-role.model',
  '../../src/features/member-logs/infrastructure/member-log-config.model',
  '../../src/features/member-logs/infrastructure/member-identity.model',
  '../../src/features/temporary-voice/infrastructure/temporary-voice-config.model',
  '../../src/features/temporary-voice/infrastructure/temporary-voice-channel.model',
  '../../src/features/registration/infrastructure/registration-config.model',
  '../../src/features/registration/infrastructure/membership-rule.model',
  '../../src/features/registration/infrastructure/registration.model',
  '../../src/features/utc-clock/infrastructure/utc-clock-config.model',
].map((path) => require(path)).concat([
  EconomyBalance, EconomyContext, EconomyLogChannel, EconomyTransaction,
]);

const saved = models.map((model) => ({
  model,
  createCollection: model.createCollection,
  createIndexes: model.createIndexes,
  indexes: model.collection.indexes,
  dropIndex: model.collection.dropIndex,
}));

(async () => {
  for (const model of models) {
    model.createCollection = async () => {};
    model.createIndexes = async () => events.push(`create:${model.modelName}`);
  }
  const indexes = new Map([
    [EconomyBalance, [
      { name: '_id_', unique: true, key: { _id: 1 } },
      { name: 'guildId_1_userId_1', unique: true, key: { guildId: 1, userId: 1 } },
      { name: 'guildId_1_contextId_1_userId_1', unique: true, key: { guildId: 1, contextId: 1, userId: 1 } },
      { name: 'guildId_1_channelId_1_contextId_1_userId_1', unique: true, key: { guildId: 1, channelId: 1, contextId: 1, userId: 1 } },
    ]],
    [EconomyContext, [
      { name: 'guildId_1_slug_1', unique: true, key: { guildId: 1, slug: 1 } },
      { name: 'guildId_1_channelId_1_slug_1', unique: true, key: { guildId: 1, channelId: 1, slug: 1 } },
    ]],
    [EconomyLogChannel, [
      { name: 'guildId_1', unique: true, key: { guildId: 1 } },
      { name: 'guildId_1_sourceChannelId_1', unique: true, key: { guildId: 1, sourceChannelId: 1 } },
    ]],
  ]);
  for (const [model, existing] of indexes) {
    model.collection.indexes = async () => existing;
    model.collection.dropIndex = async (name) => events.push(`drop:${model.modelName}:${name}`);
  }
  await ensureCollections();
  assert.deepEqual(events.filter((event) => event.startsWith('drop:')), [
    'drop:EconomyBalance:guildId_1_userId_1',
    'drop:EconomyBalance:guildId_1_channelId_1_contextId_1_userId_1',
    'drop:EconomyContext:guildId_1_channelId_1_slug_1',
    'drop:EconomyLogChannel:guildId_1_sourceChannelId_1',
  ]);
  assert.deepEqual(events.filter((event) => event.startsWith('create:')), [
    'create:EconomyBalance',
    'create:EconomyTransaction',
    'create:EconomyContext',
    'create:EconomyLogChannel',
    'create:MemberLogConfig',
    'create:MemberIdentity',
    'create:TemporaryVoiceConfig',
    'create:TemporaryVoiceChannel',
    'create:AlbionRegistrationConfig',
    'create:AlbionMembershipRule',
    'create:AlbionRegistration',
    'create:UtcClockConfig',
  ]);
  assert(events.indexOf('migrate:economy') > events.indexOf('drop:EconomyLogChannel:guildId_1_sourceChannelId_1'));
  assert(events.indexOf('create:EconomyBalance') > events.indexOf('migrate:economy'));
  console.log('✅ Migración de índices de economía verificada');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => {
  migration.migrateEconomyGlobalContexts = originalMigration;
  for (const entry of saved) {
    entry.model.createCollection = entry.createCollection;
    entry.model.createIndexes = entry.createIndexes;
    entry.model.collection.indexes = entry.indexes;
    entry.model.collection.dropIndex = entry.dropIndex;
  }
});
