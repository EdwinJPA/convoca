const { cancelReminder } = require('./reminder-manager');
const raidRegistry = require('./raid-registry');
const { deleteRaidVoiceChannelIfEmpty } = require('./raid-voice');
const RaidEvent = require('../infrastructure/raid-event.model');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('raids');

const findRegisteredRuntime = ({ raidId, messageId, guildId }) => [
  raidId && raidRegistry.getByRaidId(raidId),
  messageId && raidRegistry.getByMessageId(messageId),
].find((runtime) => runtime?.raid?.guildId === guildId) ?? null;

const findStoredRaid = ({ raidId, messageId, guildId }) => {
  if (raidId) return RaidEvent.findOne({ eventId: raidId, guildId });
  return messageId ? RaidEvent.findOne({ messageId, guildId }) : null;
};

const fetchRaidMessage = async (guild, { channelId, eventId, messageId }) => {
  if (!channelId || !messageId) return null;
  try {
    const channel = await guild.channels.fetch(channelId);
    return await channel.messages.fetch(messageId);
  } catch (error) {
    logger.warn(`No se pudo obtener el mensaje del raid #${eventId}:`, error?.message);
    return null;
  }
};

async function getOrLoadRuntime({ raidId, messageId, guild }) {
  if (!guild?.id) return null;
  const target = { raidId, messageId, guildId: guild.id };
  const registered = findRegisteredRuntime(target);
  if (registered) return registered;

  const raid = await findStoredRaid(target);
  if (!raid) return null;
  const message = await fetchRaidMessage(guild, raid);
  const runtime = { raidId: raid.eventId, raid, message, templateName: raid.templateName };
  raidRegistry.register(runtime);
  return runtime;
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
      logger.error(`finishRaid: no se pudo persistir el cierre de #${raidId}:`, error);
      return { ok: false, reason: 'persist_failed' };
    }
    try {
      cancelReminder(raidId);
    } catch (e) {
      logger.warn('finishRaid: error cancelando recordatorio:', e?.message);
    }
    await raidRegistry.renderAndEdit(raidId);

    raidRegistry.unregister(raidId);
    return { ok: true };
  });

  if (result.ok && runtime.raid.voiceChannelId) {
    try {
      await deleteRaidVoiceChannelIfEmpty(guild, runtime.raid);
    } catch (error) {
      logger.warn(`finishRaid: no se pudo limpiar el canal de voz del raid #${raidId}:`, error?.message);
    }
  }
  return result;
}

module.exports = { getOrLoadRuntime, finishRaid };
