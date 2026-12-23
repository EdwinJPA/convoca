const EMOJI_FIELDS = new Set(['emoji', 'emojiId', 'defaultEmoji']);

const catalogEntries = (catalog) => Object.values(catalog?.weapons || {})
  .flatMap((group) => group.data || [])
  .map((weapon) => [String(weapon.emoji || weapon.emojiId || ''), String(weapon.name || '')]);

const createEmojiTranslator = ({ current, known }) => {
  const nameByEmoji = new Map(known.flatMap(catalogEntries));
  const emojiByName = new Map(catalogEntries(current).map(([emoji, name]) => [name, emoji]));
  return (emoji) => emojiByName.get(nameByEmoji.get(String(emoji))) || emoji;
};

const translateEmojis = (value, translate) => {
  if (Array.isArray(value)) return value.map((item) => translateEmojis(item, translate));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    key,
    EMOJI_FIELDS.has(key) ? translate(item) : translateEmojis(item, translate),
  ]));
};

module.exports = { createEmojiTranslator, translateEmojis };
