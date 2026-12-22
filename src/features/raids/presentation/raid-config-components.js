const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

const COLOR = Object.freeze({ enabled: 0x00ffff, disabled: 0xff5555 });
const row = (...components) => new ActionRowBuilder().addComponents(...components);

const button = ({ id, label, style = ButtonStyle.Secondary, emoji, disabled = false }) => {
  const component = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled);
  return emoji ? component.setEmoji(emoji) : component;
};

module.exports = { COLOR, row, button };
