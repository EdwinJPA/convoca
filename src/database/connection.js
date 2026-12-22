const mongoose = require('mongoose');
const { environmentName } = require('../config/environment');
const { createLogger } = require('../shared/logger');

const logger = createLogger('database');

const connectDB = async () => {
  try {
    const mongoURI = process.env.MONGODB_URI;

    if (!mongoURI) {
      logger.error('MONGODB_URI no está definido en las variables de entorno');
      logger.info(`Modo actual: ${environmentName()}`);
      process.exit(1);
    }

    await mongoose.connect(mongoURI);
    logger.info(`Conectado a MongoDB exitosamente (${environmentName()})`);
  } catch (error) {
    logger.error('Error conectando a MongoDB:', error);
    process.exit(1);
  }
};

module.exports = { connectDB };
