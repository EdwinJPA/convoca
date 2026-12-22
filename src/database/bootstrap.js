const Server = require('../features/servers/infrastructure/server.model');
const Template = require('../features/templates/infrastructure/template.model');
const AuthorizedRole = require('../features/permissions/infrastructure/authorized-role.model');
const RaidEvent = require('../features/raids/infrastructure/raid-event.model');
const Weapon = require('../features/weapons/infrastructure/weapon.model');
const NotifyEvent = require('../features/notifications/infrastructure/notify-event.model');
const EconomyBalance = require('../features/economy/infrastructure/economy-balance.model');
const EconomyTransaction = require('../features/economy/infrastructure/economy-transaction.model');
const EconomyRole = require('../features/economy/infrastructure/economy-role.model');
const EconomyLogChannel = require('../features/economy/infrastructure/economy-log-channel.model');
const EconomyContext = require('../features/economy/infrastructure/economy-context.model');
const MemberLogConfig = require('../features/member-logs/infrastructure/member-log-config.model');
const MemberIdentity = require('../features/member-logs/infrastructure/member-identity.model');
const TemporaryVoiceConfig = require('../features/temporary-voice/infrastructure/temporary-voice-config.model');
const TemporaryVoiceChannel = require('../features/temporary-voice/infrastructure/temporary-voice-channel.model');
const AlbionRegistrationConfig = require('../features/registration/infrastructure/registration-config.model');
const AlbionMembershipRule = require('../features/registration/infrastructure/membership-rule.model');
const AlbionRegistration = require('../features/registration/infrastructure/registration.model');
const UtcClockConfig = require('../features/utc-clock/infrastructure/utc-clock-config.model');
const { migrateEconomyGlobalContexts } = require('./migrations/economy-global-contexts');
const { createLogger } = require('../shared/logger');

const logger = createLogger('database');

const ensureCollections = async () => {
  const models = [
    Server,
    Template,
    AuthorizedRole,
    RaidEvent,
    Weapon,
    NotifyEvent,
    EconomyBalance,
    EconomyTransaction,
    EconomyRole,
    EconomyLogChannel,
    EconomyContext,
    MemberLogConfig,
    MemberIdentity,
    TemporaryVoiceConfig,
    TemporaryVoiceChannel,
    AlbionRegistrationConfig,
    AlbionMembershipRule,
    AlbionRegistration,
    UtcClockConfig,
  ];

  for (const model of models) {
    try {
      await model.createCollection();
    } catch (err) {
      if (err && err.codeName !== 'NamespaceExists') {
        logger.warn(`No se pudo asegurar colección ${model.collection.name}: ${err.message}`);
      }
    }
  }

  const legacyIndexes = [
    [EconomyBalance, [['guildId', 'userId'], ['guildId', 'channelId', 'contextId', 'userId']]],
    [EconomyContext, [['guildId', 'channelId', 'slug']]],
    [EconomyLogChannel, [['guildId', 'sourceChannelId']]],
  ];
  for (const [model, legacyKeySets] of legacyIndexes) {
    for (const index of await model.collection.indexes()) {
      if (!index.unique) continue;
      if (legacyKeySets.some((keys) => JSON.stringify(Object.keys(index.key)) === JSON.stringify(keys))) {
        await model.collection.dropIndex(index.name);
      }
    }
  }
  await migrateEconomyGlobalContexts();
  await EconomyBalance.createIndexes();
  await EconomyTransaction.createIndexes();
  await EconomyContext.createIndexes();
  await EconomyLogChannel.createIndexes();
  await MemberLogConfig.createIndexes();
  await MemberIdentity.createIndexes();
  await TemporaryVoiceConfig.createIndexes();
  await TemporaryVoiceChannel.createIndexes();
  await AlbionRegistrationConfig.createIndexes();
  await AlbionMembershipRule.createIndexes();
  await AlbionRegistration.createIndexes();
  await UtcClockConfig.createIndexes();
};

module.exports = { ensureCollections };
