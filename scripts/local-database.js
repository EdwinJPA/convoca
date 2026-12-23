const fs = require('node:fs');
const path = require('node:path');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const HOST = '127.0.0.1';
const PORT = 27017;
const REPLICA_SET = 'rs0';
const DATA_DIRECTORY = path.join(__dirname, '..', '.data', 'mongodb');

const main = async () => {
  fs.mkdirSync(DATA_DIRECTORY, { recursive: true });
  const database = await MongoMemoryReplSet.create({
    replSet: { name: REPLICA_SET, count: 1, ip: HOST, storageEngine: 'wiredTiger' },
    instanceOpts: [{ port: PORT, dbPath: DATA_DIRECTORY, storageEngine: 'wiredTiger' }],
  });

  const stop = async () => {
    await database.stop({ doCleanup: false });
    process.exit();
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  console.log(`MongoDB local listo: mongodb://${HOST}:${PORT}/convoca?replicaSet=${REPLICA_SET}`);
  console.log('Los datos se guardan en .data/mongodb. Pulsa Ctrl+C para detenerlo.');
};

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
