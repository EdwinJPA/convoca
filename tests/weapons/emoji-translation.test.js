const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createEmojiTranslator, translateEmojis } = require('../../src/features/weapons/domain/emoji-translation');

const catalog = (emoji) => ({ weapons: { mace: { data: [{ name: 'Maza', emoji }] } } });
const production = catalog('100');
const development = catalog('200');
const translate = createEmojiTranslator({ current: development, known: [production, development] });

test('traduce los emojis de otra aplicación a los del catálogo en uso', () => {
  const weapons = { group_0: { defaultEmoji: '100', data: [{ name: 'Mi maza', units: 2, emoji: '100' }] } };
  assert.deepEqual(translateEmojis(weapons, translate), {
    group_0: { defaultEmoji: '200', data: [{ name: 'Mi maza', units: 2, emoji: '200' }] },
  });
});

test('conserva los emojis propios, los Unicode y los del catálogo en uso', () => {
  const weapons = [{ emoji: '999' }, { emoji: '⚔️' }, { emojiId: '200' }, { emoji: null }];
  assert.deepEqual(translateEmojis(weapons, translate), weapons);
});
