const { bosses } = require('./dungeon-config');
const { cleanText, hexToStr } = require('./text-decoder');

const MIN_HEX_LENGTH = 10;
const MAX_HEX_LENGTH = 20_000;
const HEX_PATTERN = /^[0-9a-f]+$/i;

const removeSpaces = (text) => text.replace(/\s/g, '');

const findBoss = (text, bossKey) => {
  const layerPattern = /layer(\d{1,2})/g;
  const needle = bossKey.toLowerCase();
  const found = [];
  let position = text.indexOf(needle);
  while (position !== -1) {
    layerPattern.lastIndex = position + needle.length;
    const match = layerPattern.exec(text);
    if (!match) break;
    const layer = Number(match[1]);
    found.push({ name: bosses[bossKey].name, position, layer, color: bosses[bossKey][layer], bossKey });
    position = text.indexOf(needle, layerPattern.lastIndex);
  }
  return found;
};

const decode = (encodedData) => {
  const text = cleanText(hexToStr(removeSpaces(encodedData)).toLowerCase());
  return Object.keys(bosses)
    .flatMap((bossKey) => findBoss(text, bossKey))
    .sort((a, b) => a.position - b.position);
};

const isValidHexData = (text) => {
  if (typeof text !== 'string') return false;
  const hex = removeSpaces(text);
  return hex.length >= MIN_HEX_LENGTH
    && hex.length <= MAX_HEX_LENGTH
    && hex.length % 2 === 0
    && HEX_PATTERN.test(hex);
};

module.exports = { decode, isValidHexData, MAX_HEX_LENGTH };
