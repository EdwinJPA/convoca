const { bosses } = require('../utils/dungeonConfig');
const { hexToStr, cleanText } = require('../utils/textDecoder');

const MAX_HEX_LENGTH = 20000;

const LAYER_REGEX = /layer(\d{1,2})/g;

class DungeonDecoder {
  static decode(encodedData) {
    try {
      const hexData = encodedData.replace(/\s/g, '');
      const stringData = hexToStr(hexData);
      const cleanedText = cleanText(stringData.toLowerCase());

      const bossPositions = [];

      for (const boss of Object.keys(bosses)) {
        const needle = boss.toLowerCase();
        let from = 0;
        let idx;

        while ((idx = cleanedText.indexOf(needle, from)) !== -1) {
          LAYER_REGEX.lastIndex = idx + needle.length;
          const match = LAYER_REGEX.exec(cleanedText);
          if (!match) break;

          const layer = parseInt(match[1], 10);
          bossPositions.push({
            name: bosses[boss].name,
            position: idx,
            layer,
            color: bosses[boss][layer],
            bossKey: boss
          });
          from = LAYER_REGEX.lastIndex;
        }
      }

      return bossPositions.sort((a, b) => (a.position || 0) - (b.position || 0));
    } catch (error) {
      throw new Error('Error al decodificar la información del calabozo');
    }
  }

  static isValidHexData(text) {
    if (!text || typeof text !== 'string') return false;

    const cleanHex = text.replace(/\s/g, '');
    const hexPattern = /^[0-9a-fA-F]+$/;

    if (cleanHex.length > MAX_HEX_LENGTH) return false;

    return hexPattern.test(cleanHex) && cleanHex.length >= 10 && cleanHex.length % 2 === 0;
  }
}

DungeonDecoder.MAX_HEX_LENGTH = MAX_HEX_LENGTH;

module.exports = DungeonDecoder;
