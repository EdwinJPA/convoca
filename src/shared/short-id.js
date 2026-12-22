const { randomInt } = require('node:crypto');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const generateShortId = (length) => Array.from(
  { length },
  () => ALPHABET[randomInt(ALPHABET.length)],
).join('');

module.exports = { generateShortId };
