const mongoose = require('mongoose');
const { environmentName } = require('../config/environment');

const connectDB = async () => {
  try {
    const mongoURI = process.env.MONGODB_URI;

    if (!mongoURI) {
      console.error('[ERROR] MONGODB_URI no está definido en las variables de entorno');
      console.error(`[INFO] Modo actual: ${environmentName()}`);
      process.exit(1);
    }

    await mongoose.connect(mongoURI);
    console.log(`[INFO] Conectado a MongoDB exitosamente (${environmentName()})`);
  } catch (error) {
    console.error('[ERROR] Error conectando a MongoDB:', error);
    process.exit(1);
  }
};

module.exports = { connectDB };
