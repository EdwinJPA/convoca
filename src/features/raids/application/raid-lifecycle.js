const { cancelReminder } = require('./reminder-manager');
const raidRegistry = require('./raid-registry');
const { deleteRaidVoiceChannelIfEmpty } = require('./raid-voice');
const RaidEvent = require('../infrastructure/raid-event.model');

async function getOrLoadRuntime({ raidId, messageId, guild }) {
  const guildId = guild?.id;
  if (!guildId) return null;

  const delGremio = (entry) => (entry && entry.raid?.guildId === guildId ? entry : null);

  let runtime = raidId ? delGremio(raidRegistry.getByRaidId(raidId)) : null;
  if (!runtime && messageId) runtime = delGremio(raidRegistry.getByMessageId(messageId));
  if (runtime) return runtime;

  const query = raidId
    ? { eventId: raidId, guildId }
    : messageId
      ? { messageId, guildId }
      : null;
  if (!query) return null;

  const raidDoc = await RaidEvent.findOne(query);
  if (!raidDoc) return null;

  let message = null;
  if (guild && raidDoc.channelId && raidDoc.messageId) {
    try {
      const channel = await guild.channels.fetch(raidDoc.channelId);
      message = await channel.messages.fetch(raidDoc.messageId);
    } catch (e) {
      console.error(`[WARN] getOrLoadRuntime: no se pudo obtener el mensaje del raid #${raidDoc.eventId}:`, e?.message);
    }
  }

  const runtimeEntry = { raidId: raidDoc.eventId, raid: raidDoc, message, templateName: raidDoc.templateName };
  raidRegistry.register(runtimeEntry);
  return runtimeEntry;
}

async function finishRaid(raidId, actorId, guild) {
  const runtime = await getOrLoadRuntime({ raidId, guild });
  if (!runtime) return { ok: false, reason: 'not_found' };
  if (runtime.raid.status === 'closed') return { ok: false, reason: 'already_closed' };

  const result = await raidRegistry.withRaidLock(raidId, async () => {
    if (runtime.raid.status === 'closed') return { ok: false, reason: 'already_closed' };
    const previous = {
      status: runtime.raid.status,
      closedBy: runtime.raid.closedBy,
      closedAt: runtime.raid.closedAt,
    };
    runtime.raid.status = 'closed';
    runtime.raid.closedBy = actorId;
    runtime.raid.closedAt = new Date();

    try {
      await raidRegistry.saveRaid(raidId);
    } catch (error) {
      runtime.raid.status = previous.status;
      runtime.raid.closedBy = previous.closedBy;
      runtime.raid.closedAt = previous.closedAt;
      console.error(`[ERROR] finishRaid: no se pudo persistir el cierre de #${raidId}:`, error);
      return { ok: false, reason: 'persist_failed' };
    }
    try {
      cancelReminder(raidId);
    } catch (e) {
      console.error('[WARN] finishRaid: error cancelando recordatorio:', e?.message);
    }
    await raidRegistry.renderAndEdit(raidId);

    raidRegistry.unregister(raidId);
    return { ok: true };
  });

  if (result.ok && runtime.raid.voiceChannelId) {
    try {
      await deleteRaidVoiceChannelIfEmpty(guild, runtime.raid);
    } catch (error) {
      console.error(`[WARN] finishRaid: no se pudo limpiar el canal de voz del raid #${raidId}:`, error?.message);
    }
  }
  return result;
}

module.exports = { getOrLoadRuntime, finishRaid };
