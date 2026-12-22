const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { brandAuthor, brandFooter } = require('../../../config/brand');
const { parseCustomEmoji } = require("../../../shared/discord/emoji");
const { client } = require('../../../shared/discord/client');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('raids');

const createBuildEmbed = (weaponCategory, weaponUrl, emojiId, templateName) => {
  const embed = new EmbedBuilder()
    .setTitle(`🔗 Build para ${weaponCategory}`)
    .setDescription(`Aquí tienes la build que debes usar para el rol **${weaponCategory}** en la actividad **${templateName}**.`)
    .setColor("#00FFFF")
    .setTimestamp()
    .setFooter(brandFooter())
    .setAuthor(brandAuthor());

  const customEmoji = parseCustomEmoji(emojiId);
  if (customEmoji) {
    embed.setThumbnail(`https://cdn.discordapp.com/emojis/${customEmoji.id}.${customEmoji.animated ? "gif" : "png"}`);
  }

  embed.addFields({
    name: "🔗 Enlace de la Build",
    value: `[Ver build en Albion Free Market](${weaponUrl})`,
    inline: false,
  });

  embed.addFields({
    name: "📋 Instrucciones",
    value: "• Haz clic en el enlace para ver la build completa\n• Equípate con los items mostrados\n• ¡Prepárate para la actividad!",
    inline: false,
  });

  return embed;
};

const createMassNotificationEmbed = (activityTitle, serverName, timeRemaining, leaderName, messageUrl = null) => {
  const embed = new EmbedBuilder()
    .setTitle(`🔔 Nueva Actividad - ${activityTitle}`)
    .setDescription(`Se ha creado una nueva actividad en **${serverName}**`)
    .setColor("#7289DA")
    .setTimestamp()
    .setFooter(brandFooter('Notificación'))
    .setAuthor(brandAuthor());

  embed.addFields({
    name: "📋 Actividad",
    value: activityTitle,
    inline: true,
  });

  embed.addFields({
    name: "🏰 Servidor",
    value: serverName,
    inline: true,
  });

  embed.addFields({
    name: "⏰ Tiempo Restante",
    value: timeRemaining,
    inline: true,
  });

  embed.addFields({
    name: "👑 Líder",
    value: leaderName,
    inline: true,
  });

  embed.addFields({
    name: "🚀 ¿Cómo unirse?",
    value: messageUrl ?
      "• Haz clic en el botón 'Ir al Evento' para ir directamente al raid\n• Usa los menús desplegables para seleccionar tu rol\n• ¡Prepárate para la aventura!" :
      "• Ve al canal donde se publicó el evento\n• Usa los menús desplegables para seleccionar tu rol\n• ¡Prepárate para la aventura!",
    inline: false,
  });

  let components = [];
  if (messageUrl) {
    const row = new ActionRowBuilder()
      .addComponents(
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setURL(messageUrl)
          .setLabel('🚀 Ir al Evento')
      );
    components = [row];
  }

  return {
    embeds: [embed],
    components
  };
};

const createReminderEmbed = (activityTitle, templateName, timeRemaining, participants = []) => {
  const embed = new EmbedBuilder()
    .setTitle(`🔔 Recordatorio de Actividad`)
    .setDescription(`¡La actividad comenzará pronto! Prepárate para unirse.`)
    .setColor("#FFD700")
    .setTimestamp()
    .setFooter(brandFooter('Recordatorio'))
    .setAuthor(brandAuthor());

  embed.addFields({
    name: "📋 Actividad",
    value: activityTitle,
    inline: true,
  });

  embed.addFields({
    name: "📝 Template",
    value: templateName,
    inline: true,
  });

  embed.addFields({
    name: "⏰ Tiempo Restante",
    value: timeRemaining,
    inline: true,
  });

  if (participants.length > 0) {
    const participantsList = participants.slice(0, 10).map(p => `• ${p}`).join('\n');
    const moreText = participants.length > 10 ? `\n... y ${participants.length - 10} más` : '';

    embed.addFields({
      name: `👥 Participantes (${participants.length})`,
      value: participantsList + moreText,
      inline: false,
    });
  } else {
    embed.addFields({
      name: "👥 Participantes",
      value: "• Aún no hay participantes",
      inline: false,
    });
  }

  embed.addFields({
    name: "🚀 Instrucciones",
    value: "• Haz clic en el botón 'Ir al Evento' para ir al canal\n• Prepárate con el equipo necesario\n• ¡Disfruta de la actividad!",
    inline: false,
  });

  return embed;
};

const createGoToEventButton = (channelId, guildId = null) => {
  let finalGuildId = guildId;
  if (!finalGuildId) {
    try {
      const channel = client.channels.cache.get(channelId);
      if (channel && channel.guild) {
        finalGuildId = channel.guild.id;
      }
    } catch (error) {
      logger.error('No se pudo obtener el guildId:', error);
    }
  }

  if (!finalGuildId) {
    finalGuildId = process.env.GUILD_ID || '@me';
  }

  const row = new ActionRowBuilder()
    .addComponents(
      new ButtonBuilder()
        .setLabel('🚀 Ir al Evento')
        .setStyle(ButtonStyle.Link)
        .setURL(`https://discord.com/channels/${finalGuildId}/${channelId}`)
    );

  return row;
};

const createReminderComponents = (channelId, guildId = null) => {
  return [createGoToEventButton(channelId, guildId)];
};

module.exports = {
  createBuildEmbed,
  createReminderEmbed,
  createMassNotificationEmbed,
  createReminderComponents,
};
