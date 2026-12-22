const { randomInt } = require('node:crypto');

const RAID_ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RAID_ID_LENGTH = 6;

function generateRaidId() {
  return Array.from({ length: RAID_ID_LENGTH }, () => RAID_ID_ALPHABET[randomInt(RAID_ID_ALPHABET.length)]).join('');
}

module.exports = { generateRaidId };
