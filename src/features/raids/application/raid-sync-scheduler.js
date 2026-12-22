const { createLogger } = require('../../../shared/logger');
const raidRegistry = require('./raid-registry');
const { syncRaidThread } = require('./raid-thread');
const { syncRaidVoiceChannel } = require('./raid-voice');
const { clearRaidVoiceReference } = require('./raid-voice-reference');

const logger = createLogger('raids');

const findActiveRaid = (raidId, interaction) => {
  const runtime = raidId
    ? raidRegistry.getByRaidId(raidId)
    : raidRegistry.getByMessageId(interaction.message?.id);
  return runtime?.raid?.status === 'active' ? runtime.raid : null;
};

const runLater = (description, task) => setImmediate(async () => {
  try {
    await task();
  } catch (error) {
    logger.warn(`${description}:`, error?.message);
  }
});

const syncVoice = async (guild, raid) => {
  const { eventId: raidId, voiceChannelId: channelId } = raid;
  const { reason } = await syncRaidVoiceChannel(guild, raid);
  if (reason === 'gone') await clearRaidVoiceReference({ guildId: guild.id, raidId, channelId });
};

const scheduleThreadSync = (raidId, interaction) => {
  const raid = findActiveRaid(raidId, interaction);
  if (!raid?.threadId) return;
  runLater(`No se pudo sincronizar el hilo del raid #${raid.eventId}`, () => syncRaidThread(interaction.guild, raid));
};

const scheduleVoiceSync = (raidId, interaction) => {
  const raid = findActiveRaid(raidId, interaction);
  if (!raid?.voiceChannelId) return;
  runLater(`No se pudo sincronizar la sala del raid #${raid.eventId}`, () => syncVoice(interaction.guild, raid));
};

module.exports = { scheduleThreadSync, scheduleVoiceSync };
