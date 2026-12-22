const hexToStr = (hex) => Buffer.from(hex, 'hex').toString('latin1');

const cleanText = (text) => text.replace(/[^a-zA-Z0-9]/g, '');

module.exports = { hexToStr, cleanText };
