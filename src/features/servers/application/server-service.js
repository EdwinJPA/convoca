const Server = require('../infrastructure/server.model');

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
      console.log(`[INFO] Nuevo servidor creado: ${guildName} (${guildId})`);
    }
    
    return server;
  } catch (error) {
    console.error('[ERROR] Error en getOrCreateServer:', error);
    throw error;
  }
};

const getServer = async (guildId) => {
  try {
    return await Server.findOne({ guildId }).populate('templates');
  } catch (error) {
    console.error('[ERROR] Error en getServer:', error);
    throw error;
  }
};

module.exports = { getOrCreateServer, getServer };
