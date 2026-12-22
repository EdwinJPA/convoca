const raidRegistry = require('./raid-registry');
const { syncRaidThread } = require('./raid-thread');
const { clearRaidVoiceReference } = require('./raid-voice-reference');
const { syncRaidVoiceChannel } = require('./raid-voice');

function scheduleThreadSync(raidId, interaction) {
  const runtime = raidId
    ? raidRegistry.getByRaidId(raidId)
    : raidRegistry.getByMessageId(interaction.message?.id);

  if (!runtime?.raid?.threadId || runtime.raid.status !== 'active') return;

  setImmediate(async () => {
    try {
      await syncRaidThread(interaction.guild, runtime.raid);
    } catch (e) {
      console.error(`[WARN] scheduleThreadSync: raid #${runtime.raidId}:`, e?.message);
    }
  });
}

const voiceMembershipActions = new Set(['join', 'joinpick', 'waitpick', 'cannotgo', 'looter']);

function scheduleRaidVoiceSync(raidId, interaction, action) {
  if (!voiceMembershipActions.has(action)) return;
  const runtime = raidId
    ? raidRegistry.getByRaidId(raidId)
    : raidRegistry.getByMessageId(interaction.message?.id);
  if (!runtime?.raid?.voiceChannelId || runtime.raid.status !== 'active') return;

  setImmediate(async () => {
    try {
      const channelId = runtime.raid.voiceChannelId;
      const result = await syncRaidVoiceChannel(interaction.guild, runtime.raid);
      if (result.reason === 'gone') {
        await clearRaidVoiceReference({
          guildId: interaction.guild.id,
          raidId: runtime.raidId,
          channelId,
        });
      }
    } catch (error) {
      console.error(`[WARN] scheduleRaidVoiceSync: raid #${runtime.raidId}:`, error?.message);
    }
  });
}

module.exports = { scheduleThreadSync, scheduleRaidVoiceSync };
