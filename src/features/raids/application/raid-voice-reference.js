const RaidEvent = require('../infrastructure/raid-event.model');
const raidRegistry = require('./raid-registry');
const { client } = require('../../../shared/discord/client');
const { buildRaidMessagePayload } = require('../rendering/raid-message');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('raids');

const clearRaidVoiceReference = async ({ guildId, raidId, channelId }) => {
  if (!raidId) return false;
  const runtime = raidRegistry.getByRaidId(raidId);
  if (runtime?.raid?.guildId === guildId) {
    return raidRegistry.withRaidLock(raidId, async () => {
      if (runtime.raid.voiceChannelId !== channelId) return false;
      runtime.raid.voiceChannelId = null;
      try {
        await raidRegistry.saveRaid(raidId);
      } catch (error) {
        runtime.raid.voiceChannelId = channelId;
        throw error;
      }
      await raidRegistry.renderAndEdit(raidId);
      return true;
    });
  }
  const raid = await RaidEvent.findOneAndUpdate(
    { eventId: raidId, guildId, voiceChannelId: channelId },
    { $set: { voiceChannelId: null, updatedAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!raid) return false;

  if (raid.channelId && raid.messageId && raid.stateVersion >= 2) {
    try {
      const channel = await client.channels.fetch(raid.channelId);
      const message = channel ? await channel.messages.fetch(raid.messageId) : null;
      if (message) {
        await message.edit(buildRaidMessagePayload(raid, raid, message));
      }
    } catch (error) {
      if (error?.code !== 10003 && error?.code !== 10008) {
        logger.warn(`No se pudo quitar del mensaje el canal de voz del raid #${raidId}:`, error?.message);
      }
    }
  }
  return true;
};

module.exports = { clearRaidVoiceReference };
