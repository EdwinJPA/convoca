const RaidEvent = require('../infrastructure/raid-event.model');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('raids');

async function getActiveRaids() {
  try {
    return await RaidEvent.find({ status: { $in: ['active', 'started'] } });
  } catch (error) {
    logger.error('Error obteniendo raids activos:', error);
    return [];
  }
}

async function closeRaidEvent(eventId) {
  try {
    return await RaidEvent.findOneAndUpdate(
      { eventId },
      { status: 'closed', updatedAt: new Date() },
      { returnDocument: 'after' }
    );
  } catch (error) {
    logger.error('Error cerrando raid:', error);
    throw error;
  }
}

module.exports = {
  getActiveRaids,
  closeRaidEvent,
};
