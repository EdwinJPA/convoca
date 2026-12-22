const { ChannelType } = require('discord.js');

const getCategoryIdForChannel = (guild, channel) => {
  if (!channel) return null;
  if (channel.parent?.type === ChannelType.GuildCategory) return channel.parent.id;
  const parent = channel.parentId ? guild.channels.cache.get(channel.parentId) : null;
  if (parent?.type === ChannelType.GuildCategory) return parent.id;
  if (parent?.parent?.type === ChannelType.GuildCategory) return parent.parent.id;
  return null;
};

const resolveActivityChannel = ({ invokedChannel, selectedCategory, selectedChannel }) => {
  const channel = selectedChannel || invokedChannel;
  if (!channel?.isTextBased?.() || typeof channel.send !== 'function') {
    throw new Error('Selecciona un canal de texto válido para publicar el raid.');
  }
  if (selectedCategory && selectedCategory.type !== ChannelType.GuildCategory) {
    throw new Error('Selecciona una categoría válida para la sala de voz.');
  }
  return channel;
};

module.exports = { resolveActivityChannel, getCategoryIdForChannel };
