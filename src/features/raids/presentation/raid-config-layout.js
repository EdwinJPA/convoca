const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { formatEmoji } = require('../../../shared/discord/emoji');
const { buildId } = require('./raid-config-ids');

const PAGE_SIZE = 25;
const clamp = (text, max) => String(text ?? '').slice(0, max);

const clampPage = (page, total) => {
  const maxPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
  return Math.min(Math.max(0, Number.parseInt(page, 10) || 0), maxPage);
};

const addPager = (components, { action, pendingId, groupKey = null, page, total }) => {
  const pages = Math.ceil(total / PAGE_SIZE);
  if (pages <= 1) return;
  const previousPage = Math.max(0, page - 1);
  const nextPage = Math.min(pages - 1, page + 1);
  const pageId = (target) => groupKey === null
    ? buildId(action, pendingId, String(target))
    : buildId(action, pendingId, groupKey, target);
  components.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(pageId(previousPage))
      .setLabel('Anterior')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('⬅️')
      .setDisabled(page <= 0),
    new ButtonBuilder()
      .setCustomId(buildId('pageinfo', pendingId, groupKey || 'groups', page))
      .setLabel(`${page + 1}/${pages}`)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(true),
    new ButtonBuilder()
      .setCustomId(pageId(nextPage))
      .setLabel('Siguiente')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('➡️')
      .setDisabled(page >= pages - 1)
  ));
};

const FIELD_VALUE_LIMIT = 1024;
const DESCRIPTION_LIMIT = 4096;

const omittedNote = (omitidas) =>
  `_…y ${omitidas} más. Se configuran igual desde el selector de abajo._`;

const splitIntoBlocks = (lines, limite) => {
  const bloques = [[]];
  let largo = 0;
  for (const linea of lines) {
    const texto = clamp(linea, limite);
    const coste = largo === 0 ? texto.length : texto.length + 1;
    if (largo + coste > limite) {
      bloques.push([texto]);
      largo = texto.length;
    } else {
      bloques[bloques.length - 1].push(texto);
      largo += coste;
    }
  }
  return bloques;
};

const packLines = (lines, limite) => {
  const [primero] = splitIntoBlocks(lines, limite);
  return { texto: primero.join('\n'), omitidas: lines.length - primero.length };
};

const addLineFields = (embed, name, lines, vacio, maxBloques = 4) => {
  if (lines.length === 0) {
    embed.addFields({ name, value: vacio, inline: false });
    return;
  }

  const bloques = splitIntoBlocks(lines, FIELD_VALUE_LIMIT);

  bloques.slice(0, maxBloques).forEach((bloque, i) => {
    embed.addFields({ name: i === 0 ? name : '​', value: bloque.join('\n'), inline: false });
  });

  const omitidas = bloques.slice(maxBloques).reduce((suma, bloque) => suma + bloque.length, 0);
  if (omitidas > 0) {
    embed.addFields({ name: '​', value: omittedNote(omitidas), inline: false });
  }
};

const renderEmoji = (value) => formatEmoji(value, '•');

module.exports = {
  clampPage,
  renderEmoji,
  clamp,
  packLines,
  DESCRIPTION_LIMIT,
  omittedNote,
  PAGE_SIZE,
  addPager,
  addLineFields,
};
