const { after, before } = require('node:test');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const mongoose = require('mongoose');

const useDatabase = ({ autoIndex = true } = {}) => {
  let server;
  before(async () => {
    server = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(server.getUri('convoca'), { autoIndex, autoCreate: autoIndex });
  });
  after(async () => {
    await mongoose.disconnect();
    await server?.stop();
  });
};

module.exports = { useDatabase };
