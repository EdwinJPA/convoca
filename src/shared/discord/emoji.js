const CUSTOM_EMOJI_NAME = 'weapon';

const CUSTOM_EMOJI_ID_REGEX = /^\d{17,20}$/;

const CUSTOM_EMOJI_TAG_REGEX = /^<(a)?:(\w{2,32}):(\d{17,20})>$/;

function toText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    if (value.id) {
      const name = /^\w{2,32}$/.test(String(value.name || '')) ? value.name : CUSTOM_EMOJI_NAME;
      return `<${value.animated ? 'a' : ''}:${name}:${value.id}>`;
    }
    if (value.name) return String(value.name).trim();
    return '';
  }
  return String(value).trim();
}

function isCustomEmojiId(value) {
  return CUSTOM_EMOJI_ID_REGEX.test(toText(value));
}

function parseCustomEmoji(value) {
  const text = toText(value);
  if (isCustomEmojiId(text)) {
    return { id: text, name: CUSTOM_EMOJI_NAME, animated: false };
  }
  const match = text.match(CUSTOM_EMOJI_TAG_REGEX);
  if (!match) return null;
  return { id: match[3], name: match[2], animated: Boolean(match[1]) };
}

function formatEmoji(value, fallback = '') {
  const text = toText(value);
  if (!text) return fallback;

  const custom = parseCustomEmoji(text);
  if (custom) {
    return `<${custom.animated ? 'a' : ''}:${custom.name}:${custom.id}>`;
  }

  const salvaged = text.match(/^<a?:[^:\s]*:(\d{17,20})>$/);
  if (salvaged) return `<:${CUSTOM_EMOJI_NAME}:${salvaged[1]}>`;

  if (text.startsWith('<') && text.endsWith('>')) return fallback;
  return text;
}

function toComponentEmoji(value) {
  const text = toText(value);
  if (!text) return undefined;

  const custom = parseCustomEmoji(text);
  if (custom) return { id: custom.id, animated: custom.animated };

  const salvaged = text.match(/^<a?:[^:\s]*:(\d{17,20})>$/);
  if (salvaged) return { id: salvaged[1] };

  if (text.startsWith('<') && text.endsWith('>')) return undefined;
  return text;
}

function applyEmoji(builder, value) {
  const emoji = toComponentEmoji(value);
  if (emoji === undefined) return builder;
  try {
    builder.setEmoji(emoji);
  } catch {
  }
  return builder;
}

module.exports = {
  CUSTOM_EMOJI_NAME,
  isCustomEmojiId,
  parseCustomEmoji,
  formatEmoji,
  toComponentEmoji,
  applyEmoji,
};
