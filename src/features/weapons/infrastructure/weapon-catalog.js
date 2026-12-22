const fs = require('fs');
const path = require('path');
const { isProd } = require('../../../config/environment');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('weapons');

const DATA_DIRECTORY = path.join(__dirname, '../data');
const PROD_FILE = 'weapons.json';
const DEV_FILE = 'weapons_dev.json';

let warned = false;

const getWeaponsPath = () => {
  const prodPath = path.join(DATA_DIRECTORY, PROD_FILE);
  if (isProd()) return prodPath;

  const devPath = path.join(DATA_DIRECTORY, DEV_FILE);
  if (fs.existsSync(devPath)) return devPath;

  if (!warned) {
    warned = true;
    logger.warn(`No existe ${DEV_FILE}; se usa ${PROD_FILE}. Los emojis no renderizarán en desarrollo.`);
  }
  return prodPath;
};

const readCatalog = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

const loadWeapons = () => readCatalog(getWeaponsPath());

const loadAllCatalogs = () => [PROD_FILE, DEV_FILE]
  .map((file) => path.join(DATA_DIRECTORY, file))
  .filter((file) => fs.existsSync(file))
  .map(readCatalog);

module.exports = { getWeaponsPath, loadAllCatalogs, loadWeapons };
