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

const omittedNote = (omitted) =>
  `_…y ${omitted} más. Se configuran igual desde el selector de abajo._`;

const splitIntoBlocks = (lines, maxLength) => {
  const blocks = [[]];
  let length = 0;
  for (const line of lines) {
    const text = clamp(line, maxLength);
    const cost = length === 0 ? text.length : text.length + 1;
    if (length + cost > maxLength) {
      blocks.push([text]);
      length = text.length;
    } else {
      blocks[blocks.length - 1].push(text);
      length += cost;
    }
  }
  return blocks;
};

const packLines = (lines, maxLength) => {
  const [firstBlock] = splitIntoBlocks(lines, maxLength);
  return { text: firstBlock.join('\n'), omitted: lines.length - firstBlock.length };
};

const addLineFields = (embed, name, lines, emptyText, maxBlocks = 4) => {
  if (lines.length === 0) {
    embed.addFields({ name, value: emptyText, inline: false });
    return;
  }

  const blocks = splitIntoBlocks(lines, FIELD_VALUE_LIMIT);

  blocks.slice(0, maxBlocks).forEach((block, i) => {
    embed.addFields({ name: i === 0 ? name : '​', value: block.join('\n'), inline: false });
  });

  const omitted = blocks.slice(maxBlocks).reduce((total, block) => total + block.length, 0);
  if (omitted > 0) {
    embed.addFields({ name: '​', value: omittedNote(omitted), inline: false });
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
