const { client } = require('../../../shared/discord/client');
const { sendDirectMessages } = require('../../../shared/discord/direct-messages');
const { enqueueDmBatch } = require('../../../shared/discord/notification-limiter');
const { formatMinutes, parseMinutes } = require('../../../shared/time');
const { participantMentions } = require('../domain/raid-state');
const RaidEvent = require('../infrastructure/raid-event.model');
const { createReminderComponents, createReminderEmbed } = require('../rendering/raid-embeds');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('raids');

const activeReminders = new Map();

const findRaid = async ({ eventId, guildId }) => {
  try {
    const raid = await RaidEvent.findOne({ eventId, guildId });
    return raid?.stateVersion >= 2 ? raid : null;
  } catch (error) {
    logger.error(`No se pudieron obtener los participantes del raid #${eventId}:`, error);
    return null;
  }
};

const fetchRecipients = async (userIds) => {
  const users = await Promise.all(userIds.map((userId) => client.users.fetch(userId).catch(() => null)));
  return users.filter((user) => user && !user.bot);
};

const sendReminder = async (reminder) => {
  const { eventId, guildId, channelId, templateName, title, leaderId, delayMs } = reminder;
  const channel = client.channels.cache.get(channelId);
  if (!channel) {
    logger.error(`No se encontró el canal ${channelId} del raid #${eventId}`);
    return;
  }

  const raid = await findRaid(reminder);
  const participants = raid ? participantMentions(raid) : [];
  const message = {
    embeds: [createReminderEmbed(title, templateName, formatMinutes(delayMs), participants)],
    components: createReminderComponents(channelId, guildId),
  };
  await channel.send(message);

  const userIds = new Set(participants.map((mention) => mention.replace(/[<@!>]/g, '')));
  userIds.add(raid?.leaderId || leaderId);
  const { sent, failed } = await enqueueDmBatch(guildId, async () => (
    sendDirectMessages(await fetchRecipients([...userIds].filter(Boolean)), message)
  ));
  logger.info(`Recordatorio del raid #${eventId}: ${sent} DM enviados, ${failed} fallidos`);
};

const fireReminder = async (reminder) => {
  try {
    await sendReminder(reminder);
  } catch (error) {
    logger.error(`No se pudo enviar el recordatorio del raid #${reminder.eventId}:`, error);
  } finally {
    activeReminders.delete(reminder.eventId);
  }
};

const cancelReminder = (eventId) => {
  const reminder = activeReminders.get(eventId);
  if (!reminder) return;
  clearTimeout(reminder.timeoutId);
  activeReminders.delete(eventId);
};

const readDelay = (raid) => {
  try {
    return parseMinutes(raid.reminder);
  } catch (error) {
    logger.error(`Recordatorio inválido en el raid #${raid.eventId}:`, error.message);
    return null;
  }
};

const rescheduleRaidReminder = (raid) => {
  cancelReminder(raid.eventId);
  if (!raid.reminder || !raid.eventTimestamp || raid.status !== 'active') return null;

  const delayMs = readDelay(raid);
  if (delayMs === null) return null;
  const untilReminder = raid.eventTimestamp * 1000 - delayMs - Date.now();
  if (untilReminder <= 0) return null;

  const { eventId, guildId, channelId, templateName, title, leaderId } = raid;
  const reminder = { eventId, guildId, channelId, templateName, title, leaderId, delayMs };
  reminder.timeoutId = setTimeout(fireReminder, untilReminder, reminder);
  activeReminders.set(eventId, reminder);
  return reminder.timeoutId;
};

const getActiveReminders = () => activeReminders;

const clearAllReminders = () => {
  for (const { timeoutId } of activeReminders.values()) clearTimeout(timeoutId);
  activeReminders.clear();
};

module.exports = { cancelReminder, rescheduleRaidReminder, getActiveReminders, clearAllReminders };
