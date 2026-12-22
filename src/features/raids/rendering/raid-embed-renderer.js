const { EmbedBuilder } = require('discord.js');
const { BRAND, brandAuthor, brandFooter, buildSupportFields } = require('../../../config/brand');
const { formatEmoji } = require('../../../shared/discord/emoji');
const {
  groupOccupancy,
  countActiveParticipants,
  attendanceReport,
  waitlistPreferenceLabels,
} = require('../domain/raid-state');

const WAITLIST_FIELD_NAME = '🕒 Lista de espera';
const CANNOTGO_FIELD_NAME = '🚫 No puedo ir';
const ATTENDANCE_CAPACITY = Number.POSITIVE_INFINITY;

function safeFieldValue(value) {
  const MAX = 1024;
  if (typeof value !== 'string') return '​';
  if (value.length <= MAX) return value;
  const lines = value.split('\n');
  let result = '';
  for (const line of lines) {
    if ((result + '\n' + line).length > MAX - 20) break;
    result = result ? `${result}\n${line}` : line;
  }
  return result + '\n*(truncado)*';
}

function formatUtcTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  const hours = String(date.getUTCHours()).padStart(2, '0');
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  return `${hours}:${minutes} UTC`;
}

function buildGroupFields(state) {
  const fields = [];
  const sortedGroups = [...state.groups].sort((a, b) => a.order - b.order);

  for (const group of sortedGroups) {
    const slots = state.slots
      .filter((s) => s.groupKey === group.groupKey)
      .sort((a, b) => a.itemIndex - b.itemIndex);
    if (slots.length === 0) continue;

    const { current } = groupOccupancy(state, group.groupKey);
    const groupEmoji = formatEmoji(group.emoji);
    const emojiTag = groupEmoji ? `${groupEmoji} ` : '';
    const name = `${emojiTag}${group.displayName} (${current}/${group.maxPlayers}):`;

    const lines = [];
    for (const slot of slots) {
      for (const u of slot.users || []) {
        lines.push(`${formatEmoji(slot.emoji)} ${slot.label || slot.weaponName} <@${u.userId}>`);
      }
    }

    fields.push({
      name,
      value: safeFieldValue(lines.length > 0 ? lines.join('\n') : '​'),
      inline: true,
    });
  }

  return fields;
}

function pushLineFields(target, name, lines, emptyText) {
  if (lines.length === 0) {
    target.push({ name, value: emptyText, inline: false });
    return;
  }

  const blocks = [[]];
  let length = 0;
  for (const line of lines) {
    const text = line.length > 1024 ? line.slice(0, 1024) : line;
    const cost = length === 0 ? text.length : text.length + 1;
    if (length + cost > 1024) {
      blocks.push([text]);
      length = text.length;
    } else {
      blocks[blocks.length - 1].push(text);
      length += cost;
    }
  }

  blocks.forEach((block, i) => {
    target.push({ name: i === 0 ? name : '​', value: block.join('\n'), inline: false });
  });
}

function rosterLine(entry) {
  const emoji = formatEmoji(entry.emoji);
  const crown = entry.isLooter ? '👑 ' : '';
  const label = entry.slotId ? entry.label : 'Looter';
  return `${emoji ? `${emoji} ` : ''}${crown}${label} <@${entry.userId}>`.trim();
}

function buildAttendanceFields(state) {
  const { attended, absent } = attendanceReport(state);
  const fields = [];
  pushLineFields(fields, `✅ Asistieron (${attended.length})`, attended.map(rosterLine), '_Nadie._');
  pushLineFields(fields, `❌ No asistieron (${absent.length})`, absent.map(rosterLine), '_Nadie._');
  return fields;
}

const MAX_EMBED_FIELDS = 25;
const MAX_EMBED_CHARS = 6000;
const MAX_MESSAGE_EMBEDS = 10;

function embedSize(embed, fields) {
  const json = embed.toJSON();
  return (
    (json.title || '').length +
    (json.description || '').length +
    (json.author?.name || '').length +
    (json.footer?.text || '').length +
    fields.reduce((suma, f) => suma + f.name.length + f.value.length, 0)
  );
}

const avisoGrupos = (ocultos) => ({
  name: '⚠️ Grupos no mostrados',
  value:
    `No fue posible mostrar **${ocultos}** grupo(s) porque el mensaje alcanzó los límites totales de Discord.`,
});

const avisoAsistencia = (ocultos) => ({
  name: '⚠️ Asistencia no mostrada al completo',
  value:
    `No caben **${ocultos}** bloque(s) más porque el mensaje alcanzó los límites totales de Discord. ` +
    'La asistencia sí quedó registrada; solo falta espacio para listarla entera.',
});

function buildRaidEmbedShell(raid, isClosed) {
  const embed = new EmbedBuilder();
  const baseTitle = raid.title || '(sin título)';
  embed.setTitle(isClosed ? `🔒 [FINALIZADO] ${baseTitle}` : baseTitle);
  embed.setColor(isClosed ? '#808080' : raid.color || '#00FFFF');
  if (raid.description) embed.setDescription(raid.description);
  embed.setAuthor(brandAuthor(BRAND.profileUrl));
  embed.setFooter(brandFooter(raid.eventId ? `Raid #${raid.eventId}` : undefined));
  embed.setTimestamp();
  return embed;
}

function buildContinuationEmbed(raid, isClosed) {
  return new EmbedBuilder()
    .setColor(isClosed ? '#808080' : raid.color || '#00FFFF');
}

function paginateRaidFields(raid, isClosed, fields) {
  const chunks = [];
  for (let index = 0; index < fields.length; index += MAX_EMBED_FIELDS) {
    chunks.push(fields.slice(index, index + MAX_EMBED_FIELDS));
  }
  if (chunks.length === 0) chunks.push([]);

  return chunks.map((chunk, index) => {
    const embed = index === 0
      ? buildRaidEmbedShell(raid, isClosed)
      : buildContinuationEmbed(raid, isClosed, index + 1);
    if (chunk.length > 0) embed.addFields(chunk);
    if (chunks.length > 1 && raid.imageSpacerUrl) {
      embed.setImage(raid.imageSpacerUrl);
    }
    if (raid.image && index === chunks.length - 1) embed.setImage(raid.image);
    return embed;
  });
}

const totalEmbedsSize = (embeds) => embeds.reduce(
  (total, embed) => total + embedSize(embed, embed.toJSON().fields || []),
  0,
);

const embedsFitDiscord = (embeds) => (
  embeds.length <= MAX_MESSAGE_EMBEDS
  && embeds.every((embed) => (embed.toJSON().fields || []).length <= MAX_EMBED_FIELDS)
  && totalEmbedsSize(embeds) <= MAX_EMBED_CHARS
);

function fitRaidEmbeds(raid, isClosed, fields, blockStart, blockLength, warningFactory) {
  const withVisibleBlock = (visible) => {
    const hidden = blockLength - visible;
    const selected = fields.slice();
    if (hidden > 0) {
      selected.splice(blockStart + visible, hidden, {
        ...warningFactory(hidden),
        inline: false,
      });
    }
    return paginateRaidFields(raid, isClosed, selected);
  };

  let visible = blockLength;
  let embeds = withVisibleBlock(visible);
  while (visible > 0 && !embedsFitDiscord(embeds)) {
    visible -= 1;
    embeds = withVisibleBlock(visible);
  }
  return embeds;
}

function renderRaidEmbeds(raid, state) {
  const isClosed = raid.status !== 'active';

  const fields = [];

  fields.push({
    name: 'Líder de la actividad:',
    value: state.leaderId ? `<@${state.leaderId}>` : '—',
  });

  if (raid.eventTimestamp) {
    fields.push({
      name: 'Hora de la actividad:',
      value: `<t:${raid.eventTimestamp}:F> (<t:${raid.eventTimestamp}:R>)`,
    });
  }

  fields.push({
    name: 'Armas a utilizar:',
    value: 'Revisa la lista de armas en el mensaje anclado.',
  });

  if (raid.rolesToJoin && raid.rolesToJoin.length > 0) {
    fields.push({
      name: 'Roles que pueden inscribirse:',
      value: raid.rolesToJoin.map((roleId) => `<@&${roleId}>`).join(', '),
    });
  }

  if (raid.threadId) {
    fields.push({
      name: '💬 Hilo privado:',
      value: isClosed
        ? `<#${raid.threadId}> — el evento terminó; sigue disponible hasta que el líder lo borre.`
        : `<#${raid.threadId}> — solo pueden escribir quienes estén anotados.`,
    });
  }

  if (raid.voiceChannelId) {
    fields.push({
      name: '🔊 Ir al evento:',
      value: `<#${raid.voiceChannelId}> — visible para todos; solo líder y participantes confirmados pueden entrar.`,
    });
  }

  const useAttendance = isClosed;
  const blockFields = useAttendance ? buildAttendanceFields(state) : buildGroupFields(state);
  const inicioGrupos = fields.length;
  fields.push(...blockFields);

  if (state.looters && state.looters.max > 0) {
    const lines = (state.looters.users || []).map((u) => `<@${u.userId}>`);
    fields.push({
      name: `👑 Looters (${state.looters.users.length}/${state.looters.max}):`,
      value: safeFieldValue(lines.length > 0 ? lines.join('\n') : '​'),
      inline: false,
    });
  }

  fields.push({
    name: '👥 Participantes',
    value: String(countActiveParticipants(state)),
    inline: false,
  });

  if (state.waitlist && state.waitlist.length > 0) {
    const lines = state.waitlist.map((w) => {
      const labels = waitlistPreferenceLabels(state, w);
      const selected = labels.length > 0 ? ` — ${labels.join(', ')}` : '';
      return `<@${w.userId}>${selected}`;
    });
    fields.push({ name: WAITLIST_FIELD_NAME, value: safeFieldValue(lines.join('\n')), inline: false });
  }

  if (state.cannotGo && state.cannotGo.length > 0) {
    const lines = state.cannotGo.map((c) => {
      const time = formatUtcTime(c.at);
      return `<@${c.userId}>${time ? ` — ${time}` : ''}`;
    });
    fields.push({ name: CANNOTGO_FIELD_NAME, value: safeFieldValue(lines.join('\n')), inline: false });
  }

  if (isClosed && (raid.closedBy || raid.closedAt || raid.startedBy || raid.startedAt)) {
    const whoId = raid.closedBy || raid.startedBy;
    const closedAt = raid.closedAt || raid.startedAt;
    const who = whoId ? `<@${whoId}>` : 'desconocido';
    const when = closedAt ? `<t:${Math.floor(new Date(closedAt).getTime() / 1000)}:R>` : '';
    fields.push({ name: '🔒 Estado', value: `Finalizado por ${who}${when ? ` · ${when}` : ''}` });
  }

  fields.push(...buildSupportFields());

  return fitRaidEmbeds(
    raid,
    isClosed,
    fields,
    inicioGrupos,
    blockFields.length,
    useAttendance ? avisoAsistencia : avisoGrupos,
  );
}

function renderRaidEmbed(raid, state) {
  return renderRaidEmbeds(raid, state)[0];
}

module.exports = { safeFieldValue, renderRaidEmbed, renderRaidEmbeds, ATTENDANCE_CAPACITY };
