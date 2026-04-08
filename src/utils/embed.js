const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");

const embedsMap = {};

/**
 * Crear un objeto EmbedBuilder
 * @param {string[]} [disabledWeapons=[]] - Valores de armas/grupos deshabilitados
 *   (e.g. "group~group_1", "weapon~group_1~0")
 */
const createEmbed = ({
  title,
  eventTimestamp,
  template,
  color,
  image,
  description,
  user,
  finalRoles = null,
  looters = null,
  raidId = null,
  disabledWeapons = [],
}) => {
  const embed = new EmbedBuilder(); // Crear una nueva instancia aquí

  setTile(embed, title, template);
  setLeader(embed, user);
  setColor(embed, color, template);
  setDescription(embed, description, template);
  showTime(embed, eventTimestamp);
  setFooter(embed, raidId);
  setAuthor(embed);
  setTitleWeapons(embed);
  setCategoriesAndUnitsFromTemplate(embed, template, disabledWeapons);
  setImage(embed, image, template);
  pingRoles(embed, template, finalRoles);
  setLootersSection(embed, looters);
  // Asegurar que las secciones principales estén siempre visibles
  ensureParticipationSections(embed);
  // Inicializar y mostrar contador de participantes activos
  updateParticipantsCounter(embed);
  // Agregar enlaces de redes sociales al final (debajo de "No puedo ir")
  addSocialLinks(embed);
  return embed;
};

/**
 * Setear el título del embed
 */
const setTile = (embed, title, template) => {
  embed.setTitle(title ?? template.title);
};

/**
 * Setear el color del embed
 */
const setColor = (embed, color, template) => {
  embed.setColor(color ?? '#00FFFF'); // Color por defecto si no se proporciona
};

/**
 * Setea el footer del embed
 * @param {EmbedBuilder} embed
 * @param {string|null} raidId - ID único del raid (opcional)
 */
const setFooter = (embed, raidId = null) => {
  embed
    .setFooter({
      text: raidId ? `Raid #${raidId} • Creado con ❤️ por Chuny` : "Creado con ❤️ por Chuny",
      iconURL: "https://example.com/image.png",
    })
    .setTimestamp();
};

/**
 * Setea la descripción según el template
 */
const setDescription = (embed, description, template) => {
  embed.setDescription(description ?? template.description);
};

/**
 * Setea el autor del embed
 */
const setAuthor = (embed) => {
  embed.setAuthor({
    name: "Chuny",
    iconURL: "https://example.com/image.png",
    url: "https://www.linkedin.com/in/edwinjpa/",
  });
};

/**
 * Crea los campos del embed a partir de un template
 * @param {*} embed - EmbedBuilder
 * @param {*} template - Template
 * @param {string[]} disabledWeapons - Valores de armas/grupos deshabilitados
 */
const setCategoriesAndUnitsFromTemplate = (embed, template, disabledWeapons = []) => {
  const fieldsArray = [];
  const entries = Object.entries(template.weapons);
  for (const [key, data] of entries) {
    // Saltar grupos completamente deshabilitados
    if (disabledWeapons.includes(`group~${key}`)) continue;

    const emojiId = data.defaultEmoji;
    const displayName = data.displayName;

    if (!data.data || !Array.isArray(data.data)) {
      console.error('Error: data.data no es un array:', data);
      continue;
    }

    // Filtrar solo los ítems de armas habilitados
    const enabledItems = data.data.filter(
      (_, i) => !disabledWeapons.includes(`weapon~${key}~${i}`)
    );

    // Si todas las armas del grupo están deshabilitadas, omitir el grupo
    if (enabledItems.length === 0) continue;

    // Calcular capacidad máxima según armas habilitadas
    const enabledSum = enabledItems.reduce((acc, item) => acc + (item.units || 1), 0);
    const units = data.max_players !== undefined
      ? Math.min(data.max_players, enabledSum)
      : enabledSum;

    if (displayName && emojiId) {
      const name = `<:${emojiId}:${emojiId}> ${displayName} (0/${units}):`;
      fieldsArray.push({
        name: name,
        value: " ",
        inline: true,
      });
    }
  }

  if (fieldsArray.length > 0) {
    embed.addFields(fieldsArray);
  }
};

/**
 * Agrega la sección de Looters al embed si se especificó el parámetro
 * @param {EmbedBuilder} embed
 * @param {number|null} looters - Número máximo de looters
 */
const setLootersSection = (embed, looters) => {
  if (looters && looters > 0) {
    embed.addFields({
      name: `👑 Looters (0/${looters}):`,
      value: '\u200b',
      inline: false,
    });
  }
};

/**
 * Asegura que las secciones "Lista de espera" y "No puedo ir" existan siempre
 */
const ensureParticipationSections = (embed) => {
  try {
    const waitlistFieldName = '🕒 Lista de espera';
    const cannotGoFieldName = '🚫 No puedo ir';

    const hasWaitlist = embed.data.fields?.some(f => f.name === waitlistFieldName);
    const hasCannotGo = embed.data.fields?.some(f => f.name === cannotGoFieldName);

    if (!hasWaitlist) {
      embed.addFields({ name: waitlistFieldName, value: '\u200b', inline: false });
    }
    if (!hasCannotGo) {
      embed.addFields({ name: cannotGoFieldName, value: '\u200b', inline: false });
    }
  } catch (e) {
    // No romper si el embed aún no tiene fields
    embed.addFields(
      { name: '🕒 Lista de espera', value: '\u200b', inline: false },
      { name: '🚫 No puedo ir', value: '\u200b', inline: false }
    );
  }
};

/**
 * Cuenta los participantes activos (solo usuarios inscritos en armas)
 * Excluye "Lista de espera" y "No puedo ir"
 */
const countActiveParticipants = (embed) => {
  try {
    const fields = embed?.data?.fields || [];
    const waitlistFieldName = '🕒 Lista de espera';
    const cannotGoFieldName = '🚫 No puedo ir';
    const userRegex = /<@!?\d+>/g;
    const uniqueUsers = new Set();

    for (const field of fields) {
      if (!field || typeof field.value !== 'string') continue;
      // Contar solo en campos de armas que siguen el patrón "(X/Y):"
      const isWeaponField = typeof field.name === 'string' && /\(\d+\/\d+\):/.test(field.name);
      if (!isWeaponField) continue;
      if (field.name === waitlistFieldName || field.name === cannotGoFieldName) continue;
      const matches = field.value.match(userRegex);
      if (matches) {
        matches.forEach(m => uniqueUsers.add(m));
      }
    }
    return uniqueUsers.size;
  } catch (e) {
    return 0;
  }
};

/**
 * Actualiza o inserta el contador de participantes encima de la lista de espera
 */
const updateParticipantsCounter = (embed) => {
  try {
    const fields = embed?.data?.fields || [];
    const counterName = '👥 Participantes';
    const waitlistFieldName = '🕒 Lista de espera';
    const count = String(countActiveParticipants(embed));

    // Remover cualquier contador previo
    const filtered = fields.filter(f => f.name !== counterName);

    // Calcular posición para insertar (antes de la lista de espera si existe)
    const waitIdx = filtered.findIndex(f => f.name === waitlistFieldName);
    const counterField = { name: counterName, value: count, inline: false };

    if (waitIdx >= 0) {
      filtered.splice(waitIdx, 0, counterField);
    } else {
      filtered.unshift(counterField);
    }

    embed.data.fields = filtered;
  } catch (e) {
    // Fallback: añadir al inicio
    const count = String(countActiveParticipants(embed));
    embed.addFields({ name: '👥 Participantes', value: count, inline: false });
  }
};

/**
 * Agrega enlaces de redes sociales al final del embed (debajo de "No puedo ir")
 */
const addSocialLinks = (embed) => {
  embed.addFields(
    {
      name: "🔗 Mis Redes Sociales",
      value: "¡Sígueme para estar al día con las últimas actualizaciones!",
      inline: false
    },
    {
      name: "🎮 Twitch",
      value: "[@chuny_dev](https://www.twitch.tv/chuny_dev)",
      inline: true
    },
    {
      name: "💬 Discord",
      value: "[Mi Canal](https://discord.gg/6fFHsmewSn)",
      inline: true
    },
    {
      name: "👤 Contacto Directo",
      value: "<@000000000000000000>",
      inline: true
    }
  );
};

module.exports.embedsMap = embedsMap;

/**
 * Construye un EmbedBuilder a partir de datos serializados (snapshot de BD).
 * @param {Object} data - embed.data tal cual se guardó en la BD
 * @returns {EmbedBuilder}
 */
const rebuildEmbedFromSnapshot = (data) => {
  const embed = new EmbedBuilder();
  if (data.title) embed.setTitle(data.title);
  if (data.description) embed.setDescription(data.description);
  if (data.color) embed.setColor(data.color);
  if (data.timestamp) embed.setTimestamp(new Date(data.timestamp));
  if (data.footer) embed.setFooter(data.footer);
  if (data.author) embed.setAuthor(data.author);
  if (data.image?.url) embed.setImage(data.image.url);
  if (data.thumbnail?.url) embed.setThumbnail(data.thumbnail.url);
  if (data.fields?.length) embed.addFields(data.fields);
  return embed;
};

/**
 * Trunca el valor de un campo embed para no superar el límite de Discord (1024 chars).
 * @param {string} value
 * @returns {string}
 */
const safeFieldValue = (value) => {
  const MAX = 1024;
  if (typeof value !== 'string') return '\u200b';
  if (value.length <= MAX) return value;
  // Truncar por líneas completas
  const lines = value.split('\n');
  let result = '';
  for (const line of lines) {
    if ((result + '\n' + line).length > MAX - 20) break;
    result = result ? `${result}\n${line}` : line;
  }
  return result + '\n*(truncado)*';
};

module.exports.rebuildEmbedFromSnapshot = rebuildEmbedFromSnapshot;
module.exports.safeFieldValue = safeFieldValue;

/**
 * Setea la imagen del embed
 */
const setImage = (embed, url, template) => {
  embed.setImage(url ?? template?.image);
};

/**
 * Pinear a los roles en el embed
 * @param {*} embed
 * @param {*} template
 * @param {*} finalRoles - Roles finales a mostrar (obligatorio ahora que templates no tienen roles)
 */
const pingRoles = (embed, template, finalRoles = null) => {
  if (finalRoles && finalRoles.length > 0) {
    const rolesString = finalRoles.map((roleId) => `<@&${roleId}>`).join(", ");
    embed.addFields({ name: "Roles válidos:", value: rolesString });
  }
};

/**
 * Mostrar la hora de inicio de la actividad usando Discord Timestamps.
 * <t:UNIX:F> → muestra fecha y hora completa según la zona horaria del usuario
 * <t:UNIX:R> → muestra tiempo relativo (ej: "en 2 horas")
 * @param {number} eventTimestamp - Unix timestamp en segundos
 */
const showTime = (embed, eventTimestamp) => {
  embed.addFields({
    name: 'Hora de la actividad:',
    value: `<t:${eventTimestamp}:F> (<t:${eventTimestamp}:R>)`,
  });
};

/**
 * Etiqueta dentro del embed al lider de la actividad
 */
const setLeader = (embed, user) => {
  embed.addFields({
    name: "Líder de la actividad:",
    value: `${user}`,
  });
};

/**
 * Muestra información de las armas
 */
const setTitleWeapons = (embed) => {
  embed.addFields({
    name: "Armas a utilizar:",
    value: "Revisa la lista de armas en el mensaje anclado.",
  });
};

/**
 * Crea un embed atractivo para mostrar la build de un arma
 * @param {string} weaponCategory - Categoría del arma (ej: "Maza íncubo")
 * @param {string} weaponUrl - URL de la build
 * @param {string} emojiId - ID del emoji del arma
 * @param {string} templateName - Nombre del template
 * @returns {EmbedBuilder} - Embed de la build
 */
const createBuildEmbed = (weaponCategory, weaponUrl, emojiId, templateName) => {
  const embed = new EmbedBuilder()
    .setTitle(`🔗 Build para ${weaponCategory}`)
    .setDescription(`Aquí tienes la build que debes usar para el rol **${weaponCategory}** en la actividad **${templateName}**.`)
    .setColor("#00FFFF")
    .setTimestamp()
    .setFooter({
      text: "Creado con ❤️ por Chuny",
      iconURL: "https://example.com/image.png",
    })
    .setAuthor({
      name: "Chuny BOT",
      iconURL: "https://example.com/image.png",
      url: "https://github.com/M8-Babbage/avalon-raid-helper",
    });

  if (emojiId) {
    embed.setThumbnail(`https://cdn.discordapp.com/emojis/${emojiId}.png`);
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

/**
 * Crea un embed para cuando no hay build específica configurada
 * @param {string} weaponCategory - Categoría del arma
 * @param {string} templateName - Nombre del template
 * @returns {EmbedBuilder} - Embed informativo
 */
const createNoBuildEmbed = (weaponCategory, templateName) => {
  const embed = new EmbedBuilder()
    .setTitle(`⚠️ ${weaponCategory}`)
    .setDescription(`No hay una build específica configurada para el rol **${weaponCategory}** en la actividad **${templateName}**.`)
    .setColor("#FFA500")
    .setTimestamp()
    .setFooter({
      text: "Creado con ❤️ por Chuny",
      iconURL: "https://example.com/image.png",
    })
    .setAuthor({
      name: "Chuny BOT",
      iconURL: "https://example.com/image.png",
      url: "https://github.com/M8-Babbage/avalon-raid-helper",
    });

  embed.addFields({
    name: "📋 Instrucciones",
    value: "• Consulta con el líder de la actividad para más detalles\n• Revisa las reglas del servidor\n• ¡Prepárate para la actividad!",
    inline: false,
  });

  return embed;
};

/**
 * Crea un embed sutil para notificaciones masivas de actividad
 * @param {string} activityTitle - Título de la actividad
 * @param {string} serverName - Nombre del servidor
 * @param {string} timeRemaining - Tiempo restante formateado
 * @param {string} leaderName - Nombre del líder
 * @param {string} messageUrl - URL del mensaje del raid (opcional)
 * @returns {Object} - Objeto con embed y componentes
 */
const createMassNotificationEmbed = (activityTitle, serverName, timeRemaining, leaderName, messageUrl = null) => {
  const embed = new EmbedBuilder()
    .setTitle(`🔔 Nueva Actividad - ${activityTitle}`)
    .setDescription(`Se ha creado una nueva actividad en **${serverName}**`)
    .setColor("#7289DA") // Color sutil de Discord
    .setTimestamp()
    .setFooter({
      text: "Chuny BOT - Notificación",
      iconURL: "https://example.com/image.png",
    })
    .setAuthor({
      name: "Chuny BOT",
      iconURL: "https://example.com/image.png",
      url: "https://github.com/M8-Babbage/avalon-raid-helper",
    });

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

  // Crear componentes si hay messageUrl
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
    components: components
  };
};

/**
 * Crea un embed atractivo para recordatorios de actividad
 * @param {string} activityTitle - Título de la actividad
 * @param {string} templateName - Nombre del template
 * @param {string} timeRemaining - Tiempo restante formateado
 * @param {Array} participants - Lista de participantes
 * @param {string} channelId - ID del canal donde se creó la actividad
 * @returns {EmbedBuilder} - Embed del recordatorio
 */
const createReminderEmbed = (activityTitle, templateName, timeRemaining, participants = [], channelId = null) => {
  const embed = new EmbedBuilder()
    .setTitle(`🔔 Recordatorio de Actividad`)
    .setDescription(`¡La actividad comenzará pronto! Prepárate para unirse.`)
    .setColor("#FFD700") // Color dorado para recordatorios
    .setTimestamp()
    .setFooter({
      text: "Chuny BOT - Recordatorio",
      iconURL: "https://example.com/image.png",
    })
    .setAuthor({
      name: "Chuny BOT",
      iconURL: "https://example.com/image.png",
      url: "https://github.com/M8-Babbage/avalon-raid-helper",
    });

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

/**
 * Crea un botón "Ir al Evento" que redirige al canal donde se creó la actividad
 * @param {string} channelId - ID del canal donde se creó la actividad
 * @param {string} guildId - ID del servidor (opcional, se detectará automáticamente)
 * @returns {ActionRowBuilder} - Fila de botones
 */
const createGoToEventButton = (channelId, guildId = null) => {
  let finalGuildId = guildId;
  if (!finalGuildId) {
    try {
      const { client } = require('./client');
      const channel = client.channels.cache.get(channelId);
      if (channel && channel.guild) {
        finalGuildId = channel.guild.id;
      }
    } catch (error) {
      console.error('[ERROR] No se pudo obtener el guildId:', error);
    }
  }

  if (!finalGuildId) {
    finalGuildId = process.env.GUILD_ID || 'YOUR_GUILD_ID';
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

/**
 * Crea componentes (botones) para notificaciones masivas
 * @param {string} channelId - ID del canal donde se creó la actividad
 * @param {string} guildId - ID del servidor (opcional)
 * @returns {Array} - Array de componentes
 */
const createMassNotificationComponents = (channelId, guildId = null) => {
  return [createGoToEventButton(channelId, guildId)];
};

/**
 * Crea componentes (botones) para recordatorios
 * @param {string} channelId - ID del canal donde se creó la actividad
 * @param {string} guildId - ID del servidor (opcional)
 * @returns {Array} - Array de componentes
 */
const createReminderComponents = (channelId, guildId = null) => {
  return [createGoToEventButton(channelId, guildId)];
};

module.exports = {
  createEmbed,
  embedsMap,
  rebuildEmbedFromSnapshot,
  safeFieldValue,
  createBuildEmbed,
  createNoBuildEmbed,
  createReminderEmbed,
  createMassNotificationEmbed,
  createGoToEventButton,
  createMassNotificationComponents,
  createReminderComponents,
  updateParticipantsCounter,
};
