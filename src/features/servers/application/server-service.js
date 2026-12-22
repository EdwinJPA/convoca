const Server = require('../infrastructure/server.model');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('servers');

const getOrCreateServer = async (guildId, guildName) => {
  try {
    let server = await Server.findOne({ guildId });
    
    if (!server) {
      server = new Server({
        guildId,
        guildName,
        templates: []
      });
      await server.save();
      logger.info(`Nuevo servidor creado: ${guildName} (${guildId})`);
    }
    
    return server;
  } catch (error) {
    logger.error('Error en getOrCreateServer:', error);
    throw error;
  }
};

const getServer = async (guildId) => {
  try {
    return await Server.findOne({ guildId }).populate('templates');
  } catch (error) {
    logger.error('Error en getServer:', error);
    throw error;
  }
};

module.exports = { getOrCreateServer, getServer };
