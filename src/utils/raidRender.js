/**
 * Renderiza el embed y los componentes (select + botones) de un raid a partir
 * de su estado estructurado (`raidState`). Sustituye a la generación/mutación
 * de texto que hacía src/utils/embed.js + src/utils/select.js.
 *
 * El embed NUNCA se muta: se reconstruye completo en cada interacción a partir
 * del estado, así que no hay líneas fantasma ni contadores desincronizados.
 */
const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} = require('discord.js');
const { formatEmoji, applyEmoji } = require('./emoji');
const {
  availableSlots,
  slotOccupancy,
  groupOccupancy,
  countActiveParticipants,
  raidRoster,
  attendanceReport,
} = require('../services/raidState');

const BRAND_ICON =
  'https://example.com/image.png';

const WAITLIST_FIELD_NAME = '🕒 Lista de espera';
const CANNOTGO_FIELD_NAME = '🚫 No puedo ir';
const MAX_OPTIONS_PER_SELECT = 25;
const MAX_ROWS = 5;

/** Jugadores por página del selector de asistencia (límite de Discord). */
const ATTENDANCE_PAGE_SIZE = MAX_OPTIONS_PER_SELECT;
/** 4 selectores + la fila del botón "Listo". */
const ATTENDANCE_MAX_PAGES = MAX_ROWS - 1;
/** Tope de jugadores que caben en el selector de asistencia. */
const ATTENDANCE_CAPACITY = ATTENDANCE_PAGE_SIZE * ATTENDANCE_MAX_PAGES;

/**
 * Trunca el valor de un campo embed para no superar el límite de 1024 chars de Discord.
 * @param {string} value
 */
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

function groupDisplayName(state, groupKey) {
  const g = state.groups.find((g) => g.groupKey === groupKey);
  return g ? g.displayName : groupKey;
}

/**
 * Construye los fields de grupo, uno por grupo, en el orden congelado en `state.groups`.
 */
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

/**
 * Reparte una lista de líneas en tantos campos como haga falta para no pasar de
 * los 1024 caracteres por campo. Los campos de continuación llevan un nombre
 * invisible (ZWSP), que es lo único que Discord acepta como "sin nombre".
 * @param {Array} target array de campos al que añadir
 * @param {string} name nombre del primer campo
 * @param {string[]} lines
 * @param {string} emptyText valor cuando no hay líneas
 */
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

/** Línea de un jugador en el informe de asistencia: arma que llevaba + mención. */
function rosterLine(entry) {
  const emoji = formatEmoji(entry.emoji);
  const crown = entry.isLooter ? '👑 ' : '';
  const label = entry.slotId ? entry.label : 'Looter';
  return `${emoji ? `${emoji} ` : ''}${crown}${label} <@${entry.userId}>`.trim();
}

/**
 * Informe de asistencia de un raid finalizado: sustituye a los bloques de grupo.
 *
 * Quien participó y no está marcado como ausente cuenta como asistente, así que
 * nada más cerrar el raid el informe ya sale completo con todos presentes.
 */
function buildAttendanceFields(state) {
  const { attended, absent } = attendanceReport(state);
  const fields = [];
  pushLineFields(fields, `✅ Asistieron (${attended.length})`, attended.map(rosterLine), '_Nadie._');
  pushLineFields(fields, `❌ No asistieron (${absent.length})`, absent.map(rosterLine), '_Nadie._');
  return fields;
}

/** Límites de un embed en Discord. */
const MAX_EMBED_FIELDS = 25;
const MAX_EMBED_CHARS = 6000;

/** Caracteres que Discord cuenta para el límite de 6000 de un embed. */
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
    `No caben **${ocultos}** grupo(s) más en el mensaje (Discord admite ${MAX_EMBED_FIELDS} bloques). ` +
    'Usa menos grupos en el template para que se vean todos.',
});

const avisoAsistencia = (ocultos) => ({
  name: '⚠️ Asistencia no mostrada al completo',
  value:
    `No caben **${ocultos}** bloque(s) más en el mensaje (Discord admite ${MAX_EMBED_FIELDS} campos). ` +
    'La asistencia sí quedó registrada; solo falta espacio para listarla entera.',
});

/**
 * Deja el embed dentro de los 25 campos y 6000 caracteres que admite Discord.
 *
 * Cada grupo del template ocupa un campo, así que a partir de 17 grupos se
 * pasaba de 25 y discord.js rechazaba el embed entero con "Invalid number
 * value": el raid no se podía publicar y, peor, tampoco volver a renderizar,
 * con lo que un raid ya publicado se quedaba congelado.
 *
 * Se recortan grupos por el final y se deja constancia. Los campos de cabecera
 * (líder, hora, hilo) y las listas de espera nunca se tocan.
 *
 * @param {EmbedBuilder} embed
 * @param {Array} fields Todos los campos, en orden.
 * @param {number} inicioGrupos Índice del primer campo del bloque recortable.
 * @param {number} numGrupos Cuántos campos tiene ese bloque.
 * @param {(ocultos:number) => {name:string, value:string}} [aviso] Campo que sustituye a lo recortado.
 * @returns {Array} Los campos que sí caben.
 */
function fitFields(embed, fields, inicioGrupos, numGrupos, aviso = avisoGrupos) {
  const armar = (visibles) => {
    const ocultos = numGrupos - visibles;
    if (ocultos <= 0) return fields.slice();
    const copia = fields.slice();
    copia.splice(inicioGrupos + visibles, ocultos, { ...aviso(ocultos), inline: false });
    return copia;
  };

  let visibles = numGrupos;
  let resultado = armar(visibles);
  while (
    visibles > 0 &&
    (resultado.length > MAX_EMBED_FIELDS || embedSize(embed, resultado) > MAX_EMBED_CHARS)
  ) {
    visibles--;
    resultado = armar(visibles);
  }
  return resultado;
}

function buildSocialFields() {
  return [
    {
      name: '🔗 Mis Redes Sociales',
      value: '¡Sígueme para estar al día con las últimas actualizaciones!',
      inline: false,
    },
    { name: '🎮 Twitch', value: '[@chuny_dev](https://www.twitch.tv/chuny_dev)', inline: true },
    { name: '💬 Discord', value: '[Mi Canal](https://discord.gg/6fFHsmewSn)', inline: true },
    { name: '👤 Contacto Directo', value: '<@000000000000000000>', inline: true },
  ];
}

/**
 * Construye el EmbedBuilder completo del raid a partir de su estado.
 * @param {Object} raid - Documento RaidEvent (o plano con la misma forma)
 * @param {Object} state - Estado estructurado (mismo raid, o el objeto de migración)
 */
function renderRaidEmbed(raid, state) {
  const embed = new EmbedBuilder();
  const isClosed = raid.status === 'closed';
  const baseTitle = raid.title || '(sin título)';

  embed.setTitle(isClosed ? `🔒 [FINALIZADO] ${baseTitle}` : baseTitle);
  embed.setColor(isClosed ? '#808080' : raid.color || '#00FFFF');
  if (raid.description) embed.setDescription(raid.description);
  if (raid.image) embed.setImage(raid.image);
  embed.setAuthor({ name: 'Chuny', iconURL: BRAND_ICON, url: 'https://www.linkedin.com/in/edwinjpa/' });
  embed.setFooter({
    text: raid.eventId ? `Raid #${raid.eventId} • Creado con ❤️ por Chuny` : 'Creado con ❤️ por Chuny',
    iconURL: BRAND_ICON,
  });
  embed.setTimestamp();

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

  if (raid.rolesToNotify && raid.rolesToNotify.length > 0) {
    fields.push({
      name: 'Roles válidos:',
      value: raid.rolesToNotify.map((roleId) => `<@&${roleId}>`).join(', '),
    });
  }

  // El hilo sobrevive al cierre del raid (solo se borra si alguien lo pide),
  // así que el enlace sigue siendo válido en un raid finalizado.
  if (raid.threadId) {
    fields.push({
      name: '💬 Hilo privado:',
      value: isClosed
        ? `<#${raid.threadId}> — el evento terminó; sigue disponible hasta que el líder lo borre.`
        : `<#${raid.threadId}> — solo pueden escribir quienes estén anotados.`,
    });
  }

  // Mientras el raid está vivo interesa quién ocupa cada arma; una vez
  // finalizado, ese mismo bloque pasa a ser el informe de asistencia
  // (asistieron / no asistieron), que es lo que queda por saber. Se muestra
  // aunque no fuera nadie: un "Asistieron (0)" explica el raid vacío mejor que
  // una lista de grupos en blanco.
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
    const lines = state.waitlist.map((w) => `<@${w.userId}>`);
    fields.push({ name: WAITLIST_FIELD_NAME, value: safeFieldValue(lines.join('\n')), inline: false });
  }

  if (state.cannotGo && state.cannotGo.length > 0) {
    const lines = state.cannotGo.map((c) => `<@${c.userId}>`);
    fields.push({ name: CANNOTGO_FIELD_NAME, value: safeFieldValue(lines.join('\n')), inline: false });
  }

  if (isClosed && (raid.closedBy || raid.closedAt)) {
    const who = raid.closedBy ? `<@${raid.closedBy}>` : 'desconocido';
    const when = raid.closedAt ? `<t:${Math.floor(new Date(raid.closedAt).getTime() / 1000)}:R>` : '';
    fields.push({ name: '🔒 Estado', value: `Finalizado por ${who}${when ? ` · ${when}` : ''}` });
  }

  fields.push(...buildSocialFields());

  embed.addFields(
    fitFields(
      embed,
      fields,
      inicioGrupos,
      blockFields.length,
      useAttendance ? avisoAsistencia : avisoGrupos
    )
  );
  return embed;
}

function optionFromSlot(state, slot) {
  const { current, max } = slotOccupancy(state, slot.slotId);
  const groupName = groupDisplayName(state, slot.groupKey);
  const label = slot.label || slot.weaponName || 'Arma';

  // Un grupo puede repetir la misma arma en varios slots (cada uno con su propio
  // cupo). Con etiquetas idénticas el usuario no sabría cuál está eligiendo, así
  // que se numeran las repetidas por su orden dentro del grupo.
  const sameLabel = state.slots.filter(
    (s) => s.groupKey === slot.groupKey && (s.label || s.weaponName || 'Arma') === label
  );
  const suffix = sameLabel.length > 1
    ? ` (${sameLabel.findIndex((s) => s.slotId === slot.slotId) + 1}/${sameLabel.length})`
    : '';

  const opt = new StringSelectMenuOptionBuilder()
    .setLabel(`${label}${suffix}`.slice(0, 100))
    .setValue(slot.slotId)
    .setDescription(`Grupo: ${groupName} · ${current}/${max}`.slice(0, 100));
  applyEmoji(opt, slot.emoji);
  return opt;
}

/** Reparte slots disponibles en selects de <=25 opciones, sin partir un grupo salvo que lo exceda solo. */
function binPackSlotsByGroup(slots) {
  const byGroup = new Map();
  for (const slot of slots) {
    if (!byGroup.has(slot.groupKey)) byGroup.set(slot.groupKey, []);
    byGroup.get(slot.groupKey).push(slot);
  }

  const bins = [];
  for (const groupSlots of byGroup.values()) {
    if (groupSlots.length > MAX_OPTIONS_PER_SELECT) {
      for (let i = 0; i < groupSlots.length; i += MAX_OPTIONS_PER_SELECT) {
        bins.push(groupSlots.slice(i, i + MAX_OPTIONS_PER_SELECT));
      }
      continue;
    }
    const bin = bins.find((b) => b.length + groupSlots.length <= MAX_OPTIONS_PER_SELECT);
    if (bin) bin.push(...groupSlots);
    else bins.push([...groupSlots]);
  }
  return bins;
}

function buildJoinSelectRows(raid, state, availableRoomForRows) {
  const avail = availableSlots(state);
  if (avail.length === 0) return [];

  // Demasiadas opciones para listarlas todas: modo dos pasos (elegir grupo primero).
  if (avail.length > 100) {
    const groupKeys = [...new Set(avail.map((s) => s.groupKey))].slice(0, MAX_OPTIONS_PER_SELECT);
    const options = groupKeys.map((gk) => {
      const { current, max } = groupOccupancy(state, gk);
      return new StringSelectMenuOptionBuilder()
        .setLabel(groupDisplayName(state, gk).slice(0, 100))
        .setValue(gk)
        .setDescription(`${current}/${max} ocupados`.slice(0, 100));
    });
    const select = new StringSelectMenuBuilder()
      .setCustomId(`raid:group:${raid.eventId}`)
      .setPlaceholder('Elige tu grupo')
      .addOptions(options);
    return [new ActionRowBuilder().addComponents(select)];
  }

  const bins = binPackSlotsByGroup(avail).slice(0, availableRoomForRows);
  return bins.map((binSlots, page) => {
    const options = binSlots.map((slot) => optionFromSlot(state, slot));
    const groupNames = [...new Set(binSlots.map((s) => groupDisplayName(state, s.groupKey)))];
    const select = new StringSelectMenuBuilder()
      .setCustomId(`raid:join:${raid.eventId}:${page}`)
      .setPlaceholder(`Elige tu rol — ${groupNames.join(', ')}`.slice(0, 150))
      .addOptions(options);
    return new ActionRowBuilder().addComponents(select);
  });
}

function buildButtonRow(raid, state) {
  const buttons = [
    new ButtonBuilder()
      .setCustomId(`raid:wait:${raid.eventId}`)
      .setLabel('Lista de espera')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('🕒'),
    new ButtonBuilder()
      .setCustomId(`raid:cannotgo:${raid.eventId}`)
      .setLabel('No puedo ir')
      .setStyle(ButtonStyle.Danger)
      .setEmoji('🚫'),
  ];
  if (state.looters && state.looters.max > 0) {
    buttons.push(
      new ButtonBuilder()
        .setCustomId(`raid:looter:${raid.eventId}`)
        .setLabel('Looters')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('👑')
    );
  }
  buttons.push(
    new ButtonBuilder()
      .setCustomId(`raid:finish:${raid.eventId}`)
      .setLabel('Finalizar evento')
      .setStyle(ButtonStyle.Danger)
      .setEmoji('🔒')
  );
  return new ActionRowBuilder().addComponents(buttons);
}

/** Botón que dispara el borrado (con confirmación) del hilo privado. */
function buildThreadDeleteButton(raid) {
  return new ButtonBuilder()
    .setCustomId(`raid:thdel:${raid.eventId}`)
    .setLabel('Eliminar hilo')
    .setStyle(ButtonStyle.Danger)
    .setEmoji('🗑️');
}

/**
 * Fila con el botón de borrar el hilo, para colgarla de un panel efímero
 * (el de asistencia). null si el raid ya no tiene hilo que borrar.
 * @returns {ActionRowBuilder|null}
 */
function renderThreadDeleteRow(raid) {
  if (!raid?.threadId) return null;
  return new ActionRowBuilder().addComponents(buildThreadDeleteButton(raid));
}

/**
 * Acciones que quedan en un raid finalizado: registrar quién no apareció y,
 * si el hilo privado sigue vivo, borrarlo. El borrado nunca es automático, así
 * que este botón es la única vía para quitarlo de en medio.
 * @returns {ActionRowBuilder[]} vacío si no queda ninguna acción
 */
function buildClosedRaidRows(raid, state) {
  const buttons = [];

  if (raidRoster(state).length > 0) {
    buttons.push(
      new ButtonBuilder()
        .setCustomId(`raid:att:${raid.eventId}`)
        .setLabel('Registrar asistencia')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('📋')
    );
  }

  if (raid.threadId) buttons.push(buildThreadDeleteButton(raid));

  return buttons.length > 0 ? [new ActionRowBuilder().addComponents(buttons)] : [];
}

/**
 * Construye los componentes (selects + botones) del mensaje del raid.
 *
 * Un raid cerrado ya no admite inscripciones, pero conserva los botones para
 * registrar la asistencia (es justo después de finalizar cuando se sabe quién
 * apareció de verdad) y para borrar el hilo privado cuando ya no haga falta.
 */
function renderRaidComponents(raid, state) {
  if (raid.status !== 'active') {
    return buildClosedRaidRows(raid, state);
  }

  const rows = [];
  const avail = availableSlots(state);
  const hasAnySlot = state.slots.some((s) => !s.disabled);

  if (avail.length > 0) {
    rows.push(...buildJoinSelectRows(raid, state, MAX_ROWS - 1));
  } else if (hasAnySlot) {
    const disabledSelect = new StringSelectMenuBuilder()
      .setCustomId(`raid:full:${raid.eventId}`)
      .setPlaceholder('🔒 Raid completo')
      .setDisabled(true)
      .addOptions(new StringSelectMenuOptionBuilder().setLabel('Raid completo').setValue('none'));
    rows.push(new ActionRowBuilder().addComponents(disabledSelect));
  }

  rows.push(buildButtonRow(raid, state));
  return rows.slice(0, MAX_ROWS);
}

/**
 * Select ephemeral de segundo paso (modo >100 opciones): arma dentro de un grupo elegido.
 * @returns {ActionRowBuilder|null}
 */
function renderGroupPickSelect(raid, state, groupKey) {
  const avail = availableSlots(state)
    .filter((s) => s.groupKey === groupKey)
    .slice(0, MAX_OPTIONS_PER_SELECT);
  if (avail.length === 0) return null;
  const options = avail.map((slot) => optionFromSlot(state, slot));
  const select = new StringSelectMenuBuilder()
    .setCustomId(`raid:joinpick:${raid.eventId}:${groupKey}`)
    .setPlaceholder('Elige tu arma')
    .addOptions(options);
  return new ActionRowBuilder().addComponents(select);
}

/**
 * Select(s) ephemeral(es) para elegir por cuáles armas esperar en la lista de espera.
 * Incluye TODOS los slots no deshabilitados (llenos o no): si el elegido tiene
 * cupo, el handler une directo; si no, agrega a la waitlist.
 * @returns {ActionRowBuilder[]}
 */
function renderWaitlistSelect(raid, state) {
  const slots = state.slots.filter((s) => !s.disabled);
  if (slots.length === 0) return [];

  const chunks = [];
  for (let i = 0; i < slots.length; i += MAX_OPTIONS_PER_SELECT) {
    chunks.push(slots.slice(i, i + MAX_OPTIONS_PER_SELECT));
  }

  return chunks.slice(0, MAX_ROWS).map((chunk, page) => {
    const options = chunk.map((slot) => optionFromSlot(state, slot));
    const select = new StringSelectMenuBuilder()
      .setCustomId(`raid:waitpick:${raid.eventId}:${page}`)
      .setPlaceholder('Arma(s) para las que quieres esperar')
      .setMinValues(1)
      .setMaxValues(options.length)
      .addOptions(options);
    return new ActionRowBuilder().addComponents(select);
  });
}

/**
 * Panel efímero de asistencia: el líder marca a quienes NO aparecieron.
 *
 * Los ya marcados vienen preseleccionados (`setDefault`), así que el selector
 * funciona como un interruptor: deseleccionar a alguien lo devuelve a
 * "asistió". Cada página se guarda por su cuenta contra la BD, sin estado
 * intermedio en memoria, así que el panel se puede reabrir cuando sea.
 *
 * @param {Object} raid
 * @param {Array} roster salida de raidState.raidRoster
 * @param {Set<string>} absentIds
 * @returns {ActionRowBuilder[]} selectores + la fila del botón "Listo"
 */
function renderAttendanceRows(raid, roster, absentIds) {
  const pages = [];
  for (let i = 0; i < roster.length; i += ATTENDANCE_PAGE_SIZE) {
    pages.push(roster.slice(i, i + ATTENDANCE_PAGE_SIZE));
  }

  const rows = pages.slice(0, ATTENDANCE_MAX_PAGES).map((chunk, page) => {
    const options = chunk.map((entry) => {
      const absent = absentIds.has(entry.userId);
      const weapon = entry.slotId ? entry.label || 'Sin arma' : 'Looter';
      const opt = new StringSelectMenuOptionBuilder()
        .setLabel((entry.username || entry.userId).slice(0, 100))
        .setValue(entry.userId)
        .setDescription(`${absent ? '❌ No asistió' : '✅ Asistió'} · ${weapon}`.slice(0, 100))
        .setDefault(absent);
      applyEmoji(opt, entry.emoji);
      return opt;
    });

    const total = Math.min(pages.length, ATTENDANCE_MAX_PAGES);
    const select = new StringSelectMenuBuilder()
      .setCustomId(`raid:attpick:${raid.eventId}:${page}`)
      .setPlaceholder(
        (total > 1
          ? `Marca quienes NO asistieron (${page + 1}/${total})`
          : 'Marca quienes NO asistieron').slice(0, 150)
      )
      // 0 permite dejar la página entera como "todos asistieron".
      .setMinValues(0)
      .setMaxValues(options.length)
      .addOptions(options);
    return new ActionRowBuilder().addComponents(select);
  });

  rows.push(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`raid:attdone:${raid.eventId}`)
        .setLabel('Listo')
        .setStyle(ButtonStyle.Success)
        .setEmoji('✅')
    )
  );
  return rows;
}

module.exports = {
  safeFieldValue,
  renderRaidEmbed,
  renderRaidComponents,
  renderThreadDeleteRow,
  renderGroupPickSelect,
  renderWaitlistSelect,
  renderAttendanceRows,
  ATTENDANCE_PAGE_SIZE,
  ATTENDANCE_CAPACITY,
};
