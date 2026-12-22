const { parseMinutes, formatMinutes } = require('./time');
const { createReminderEmbed } = require('./embed');
const { enqueueDmBatch } = require('./notificationLimiter');

const activeReminders = new Map();

const createReminder = (interactionId, reminderTime, eventTimestampMs, templateName, channelId, guildId, activityTitle, participants = []) => {
  try {
    const reminderDelayMs = parseMinutes(reminderTime);

    const fireAtMs = eventTimestampMs - reminderDelayMs;
    const delayMs = fireAtMs - Date.now();

    if (delayMs <= 0) {
      console.log(`[WARNING] El recordatorio para "${activityTitle}" no se puede programar: el tiempo de disparo ya pasó`);
      return null;
    }

    const timeoutId = setTimeout(async () => {
      await sendReminderNotification(interactionId, templateName, channelId, guildId, activityTitle, participants);
      activeReminders.delete(interactionId);
    }, delayMs);

    activeReminders.set(interactionId, {
      timeoutId,
      participants,
      templateName,
      channelId,
      guildId,
      activityTitle,
      reminderTime,
      interestedUsers: new Set()
    });

    console.log(`[INFO] Recordatorio creado para "${activityTitle}" - disparo en ${Math.round(delayMs / 60000)} min`);
    return timeoutId;
  } catch (error) {
    console.error('[ERROR] Error creando recordatorio:', error);
    return null;
  }
};

const updateReminderParticipants = (interactionId, participants) => {
  const reminder = activeReminders.get(interactionId);
  if (reminder) {
    reminder.participants = participants;
    activeReminders.set(interactionId, reminder);
  }
};

const addInterestedUser = (interactionId, userId) => {
  const reminder = activeReminders.get(interactionId);
  if (reminder && reminder.interestedUsers) {
    reminder.interestedUsers.add(userId);
    activeReminders.set(interactionId, reminder);
  }
};

const sendReminderNotification = async (interactionId, templateName, channelId, guildId, activityTitle, participants) => {
  try {
    const { client } = require('./client');
    const channel = client.channels.cache.get(channelId);

    if (!channel) {
      console.error(`[ERROR] No se encontró el canal ${channelId}`);
      return;
    }

    const reminder = activeReminders.get(interactionId);
    const reminderTimeFormatted = reminder ? formatMinutes(parseMinutes(reminder.reminderTime)) : 'pronto';

    let updatedParticipants = participants || [];
    let raidDoc = null;
    try {
      const RaidEvent = require('../database/models/RaidEvent');
      const { participantMentions } = require('../services/raidState');
      raidDoc = await RaidEvent.findOne({ eventId: interactionId, guildId });
      if (raidDoc && raidDoc.stateVersion >= 2) {
        const extractedParticipants = participantMentions(raidDoc);
        if (extractedParticipants.length > 0) {
          updatedParticipants = extractedParticipants;
          console.log(`[INFO] Participantes actualizados desde el estado del raid: ${updatedParticipants.length} usuarios`);
        }
      }
    } catch (fetchError) {
      console.error('[ERROR] Error obteniendo participantes del raid:', fetchError);
    }

    const reminderEmbed = createReminderEmbed(activityTitle, templateName, reminderTimeFormatted, updatedParticipants, channelId);

    const { createReminderComponents } = require('./embed');
    const components = createReminderComponents(channelId, guildId);

    await channel.send({
      embeds: [reminderEmbed],
      components: components
    });

    const interestedUsers = reminder?.interestedUsers || new Set();

    updatedParticipants.forEach(participant => {
      const userId = participant.replace(/[<@!>]/g, '');
      if (userId && userId.length > 0) {
        interestedUsers.add(userId);
      }
    });

    if (raidDoc?.leaderId) interestedUsers.add(raidDoc.leaderId);

    let successfulDMs = 0;
    let failedDMs = 0;

    await enqueueDmBatch(guildId, async () => {
      for (const userId of interestedUsers) {
        try {
          const user = await client.users.fetch(userId);

          if (user && !user.bot) {
            await user.send({
              embeds: [reminderEmbed],
              components: components
            });
            successfulDMs++;
          }
        } catch (dmError) {
          console.error(`[ERROR] No se pudo enviar DM a ${userId}:`, dmError.message);
          failedDMs++;
        }
        await new Promise((r) => setTimeout(r, 250));
      }
    });

    console.log(`[INFO] Recordatorio enviado para ${templateName}: ${successfulDMs} DMs exitosos, ${failedDMs} DMs fallidos, ${updatedParticipants.length} participantes`);
  } catch (error) {
    console.error('[ERROR] Error enviando recordatorio:', error);
  }
};

const cancelReminder = (interactionId) => {
  const reminder = activeReminders.get(interactionId);
  if (reminder) {
    clearTimeout(reminder.timeoutId);
    activeReminders.delete(interactionId);
    console.log(`[INFO] Recordatorio cancelado para ${interactionId}`);
  }
};

const rescheduleRaidReminder = (raid) => {
  cancelReminder(raid.eventId);
  if (!raid.reminder || !raid.eventTimestamp || raid.status !== 'active') return null;

  const timeoutId = createReminder(
    raid.eventId,
    raid.reminder,
    raid.eventTimestamp * 1000,
    raid.templateName,
    raid.channelId,
    raid.guildId,
    raid.title,
    []
  );
  if (timeoutId && raid.leaderId) addInterestedUser(raid.eventId, raid.leaderId);
  return timeoutId;
};

const getActiveReminders = () => {
  return activeReminders;
};

const clearAllReminders = () => {
  for (const [interactionId, reminder] of activeReminders) {
    clearTimeout(reminder.timeoutId);
  }
  activeReminders.clear();
  console.log('[INFO] Todos los recordatorios han sido limpiados');
};

module.exports = {
  createReminder,
  updateReminderParticipants,
  addInterestedUser,
  cancelReminder,
  rescheduleRaidReminder,
  getActiveReminders,
  clearAllReminders
};
