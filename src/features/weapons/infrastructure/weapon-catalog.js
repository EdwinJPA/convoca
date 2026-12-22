const fs = require('fs');
const path = require('path');
const { isProd } = require('../../../config/environment');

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
    console.warn(`[WEAPONS] No existe ${DEV_FILE}; se usa ${PROD_FILE}. Los emojis no renderizarán en desarrollo.`);
  }
  return prodPath;
};

const loadWeapons = () => JSON.parse(fs.readFileSync(getWeaponsPath(), 'utf8'));

module.exports = { getWeaponsPath, loadWeapons, isProd, PROD_FILE, DEV_FILE };
