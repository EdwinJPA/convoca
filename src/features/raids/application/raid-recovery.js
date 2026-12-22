const { getActiveRaids, closeRaidEvent } = require('./raid-event-service');
const raidRegistry = require('./raid-registry');
const { migrateFromSnapshot } = require('./raid-state-migration');
const { deleteRaidVoiceChannelIfEmpty } = require('./raid-voice');
const { createReminder } = require('./reminder-manager');
const { buildRaidMessagePayload } = require('../rendering/raid-message');

const EXPIRATION_MS = 2 * 60 * 60 * 1000;
const UNKNOWN_CHANNEL = 10003;
const UNKNOWN_MESSAGE = 10008;
const STRUCTURED_STATE_VERSION = 2;

const isExpired = (raid, now = Date.now()) => Boolean(raid.eventTimestamp)
  && raid.eventTimestamp * 1000 + EXPIRATION_MS < now;

const hasLegacyStart = (raid) => raid.status === 'started'
  || (raid.status === 'active' && Boolean(raid.voiceChannelId));

const fetchRaidMessage = async (raid, client) => {
  const channel = await client.channels.fetch(raid.channelId);
  return channel ? channel.messages.fetch(raid.messageId) : null;
};

const sealRaidMessage = async (raid, client, reason) => {
  try {
    const runtime = raidRegistry.getByRaidId(raid.eventId);
    if (runtime) {
      runtime.raid.status = 'closed';
      await raidRegistry.renderAndEdit(raid.eventId);
      raidRegistry.unregister(raid.eventId);
      return;
    }
    if (!raid.channelId || !raid.messageId) return;
    const message = await fetchRaidMessage(raid, client);
    if (!message) return;

    raid.status = 'closed';
    const payload = raid.stateVersion >= STRUCTURED_STATE_VERSION
      ? buildRaidMessagePayload(raid, raid, message)
      : { components: [] };
    await message.edit(payload);
  } catch (error) {
    if (error?.code === UNKNOWN_CHANNEL || error?.code === UNKNOWN_MESSAGE) return;
    console.error(`[WARN] ${reason}: no se pudieron desactivar los botones del raid #${raid.eventId}:`, error?.message);
  }
};

const removeEmptyVoiceChannel = async (raid, client, reason) => {
  const guild = raid.voiceChannelId ? client.guilds.cache.get(raid.guildId) : null;
  if (!guild) return;
  try {
    await deleteRaidVoiceChannelIfEmpty(guild, raid);
  } catch (error) {
    console.error(`[WARN] ${reason}: no se pudo limpiar el canal de voz del raid #${raid.eventId}:`, error?.message);
  }
};

const closeRaidAndSeal = async (raid, client, reason) => {
  await closeRaidEvent(raid.eventId);
  await sealRaidMessage(raid, client, reason);
  await removeEmptyVoiceChannel(raid, client, reason);
};

const restoreReminder = (raid) => {
  if (raid.status !== 'active' || !raid.reminder || !raid.eventTimestamp) return false;
  try {
    return createReminder(
      raid.eventId,
      raid.reminder,
      raid.eventTimestamp * 1000,
      raid.templateName,
      raid.channelId,
      raid.guildId,
      raid.title,
      [],
    ) !== null;
  } catch (error) {
    console.error(`[WARN] Raid #${raid.eventId}: no se pudo reprogramar el recordatorio:`, error?.message);
    return false;
  }
};

const finalizeLegacyStart = async (raid, client) => {
  raid.status = 'closed';
  raid.startedAt ||= raid.updatedAt || new Date();
  raid.closedBy ||= raid.startedBy;
  raid.closedAt ||= raid.startedAt;
  await raid.save();
  await sealRaidMessage(raid, client, 'migración de evento iniciado');
};

const migrateLegacyState = async (raid, client) => {
  const result = await migrateFromSnapshot(raid);
  if (!result.ok) {
    console.error(`[MIGRATE] Raid #${raid.eventId}: no se pudo migrar (${result.reason}). Se cierra.`);
    await closeRaidAndSeal(raid, client, 'migración fallida');
    return false;
  }
  await raid.save();
  if (result.warnings?.length) {
    console.log(`[MIGRATE] Raid #${raid.eventId}: ${result.warnings.join(' | ')}`);
  }
  return true;
};

const reattachRaid = async (raid, client) => {
  const message = await fetchRaidMessage(raid, client);
  if (!message) {
    await closeRaidAndSeal(raid, client, 'mensaje inexistente');
    return false;
  }
  raidRegistry.register({ raidId: raid.eventId, raid, message, templateName: raid.templateName });
  await raidRegistry.renderAndEdit(raid.eventId);
  return true;
};

const recoverRaid = async (raid, client, summary) => {
  if (hasLegacyStart(raid)) {
    await finalizeLegacyStart(raid, client);
    summary.finalized += 1;
    return;
  }
  if (isExpired(raid)) {
    await closeRaidAndSeal(raid, client, 'expiración al arrancar');
    summary.expired += 1;
    return;
  }
  if (raid.stateVersion < STRUCTURED_STATE_VERSION) {
    if (!await migrateLegacyState(raid, client)) return;
    summary.migrated += 1;
  }
  if (!raid.channelId || !raid.messageId) return;
  if (!await reattachRaid(raid, client)) return;
  summary.reattached += 1;
  if (restoreReminder(raid)) summary.reminders += 1;
};

const recoverActiveRaids = async (client) => {
  const summary = { finalized: 0, expired: 0, migrated: 0, reattached: 0, reminders: 0 };
  for (const raid of await getActiveRaids()) {
    try {
      await recoverRaid(raid, client, summary);
    } catch (error) {
      console.error(`[WARN] Raid #${raid.eventId}: no se pudo recuperar:`, error?.message);
    }
  }
  return summary;
};

const closeExpiredRaids = async (client) => {
  let closed = 0;
  for (const raid of await getActiveRaids()) {
    if (!isExpired(raid)) continue;
    await closeRaidAndSeal(raid, client, 'limpieza periódica');
    raidRegistry.unregister(raid.eventId);
    closed += 1;
  }
  return closed;
};

module.exports = { isExpired, recoverActiveRaids, closeExpiredRaids };
