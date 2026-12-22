const RaidEvent = require('../infrastructure/raid-event.model');

async function getActiveRaids() {
  try {
    return await RaidEvent.find({ status: { $in: ['active', 'started'] } });
  } catch (error) {
    console.error('[ERROR] Error obteniendo raids activos:', error);
    return [];
  }
}

async function closeRaidEvent(eventId) {
  try {
    return await RaidEvent.findOneAndUpdate(
      { eventId },
      { status: 'closed', updatedAt: new Date() },
      { new: true }
    );
  } catch (error) {
    console.error('[ERROR] Error cerrando raid:', error);
    throw error;
  }
}

module.exports = {
  getActiveRaids,
  closeRaidEvent,
};
