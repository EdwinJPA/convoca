const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} = require('discord.js');
const { applyEmoji } = require('../../../shared/discord/emoji');
const { availableSlots, groupOccupancy, waitlistWeaponChoices } = require('../domain/raid-state');
const {
  MAX_OPTIONS_PER_SELECT,
  groupDisplayName,
  optionFromSlot,
} = require('./raid-component-renderer');

const ATTENDANCE_PAGE_SIZE = MAX_OPTIONS_PER_SELECT;

function availableGroupKeys(state) {
  const available = new Set(availableSlots(state).map((slot) => slot.groupKey));
  return (state.groups || [])
    .map((group) => group.groupKey)
    .filter((groupKey) => available.has(groupKey));
}

function renderGroupBrowser(raid, state, requestedPage = 0, filteredGroupKeys = null) {
  const allAvailable = availableGroupKeys(state);
  const available = new Set(allAvailable);
  const filtered = Array.isArray(filteredGroupKeys);
  const groupKeys = filtered
    ? [...new Set(filteredGroupKeys)].filter((groupKey) => available.has(groupKey))
    : allAvailable;
  const pageCount = filtered ? 1 : Math.max(1, Math.ceil(groupKeys.length / MAX_OPTIONS_PER_SELECT));
  const page = filtered
    ? 0
    : Math.min(Math.max(0, Number(requestedPage) || 0), pageCount - 1);
  const visibleKeys = groupKeys.slice(
    page * MAX_OPTIONS_PER_SELECT,
    page * MAX_OPTIONS_PER_SELECT + MAX_OPTIONS_PER_SELECT,
  );
  if (visibleKeys.length === 0) {
    return { rows: [], page, pageCount, total: groupKeys.length, truncated: false };
  }

  const options = visibleKeys.map((groupKey) => {
    const { current, max } = groupOccupancy(state, groupKey);
    return new StringSelectMenuOptionBuilder()
      .setLabel(groupDisplayName(state, groupKey).slice(0, 100))
      .setValue(groupKey)
      .setDescription(`${current}/${max} ocupados`.slice(0, 100));
  });
  const rows = [new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`raid:grouppick:${raid.eventId}`)
      .setPlaceholder('Elige un grupo con plazas')
      .setMinValues(1)
      .setMaxValues(1)
      .addOptions(options)
  )];

  const buttons = [];
  if (!filtered && pageCount > 1) {
    buttons.push(
      new ButtonBuilder()
        .setCustomId(`raid:grouppage:${raid.eventId}:${Math.max(0, page - 1)}`)
        .setLabel('Anterior').setStyle(ButtonStyle.Secondary).setEmoji('⬅️').setDisabled(page === 0),
      new ButtonBuilder()
        .setCustomId(`raid:grouppage:${raid.eventId}:${Math.min(pageCount - 1, page + 1)}`)
        .setLabel('Siguiente').setStyle(ButtonStyle.Secondary).setEmoji('➡️').setDisabled(page + 1 >= pageCount),
    );
  }
  if (filtered) {
    buttons.push(new ButtonBuilder()
      .setCustomId(`raid:grouppage:${raid.eventId}:0`)
      .setLabel('Ver todos').setStyle(ButtonStyle.Secondary));
  }
  buttons.push(new ButtonBuilder()
    .setCustomId(`raid:groupsearch:${raid.eventId}`)
    .setLabel('Buscar grupo').setStyle(ButtonStyle.Primary).setEmoji('🔎'));
  rows.push(new ActionRowBuilder().addComponents(buttons));

  return {
    rows,
    page,
    pageCount,
    total: groupKeys.length,
    truncated: filtered && groupKeys.length > MAX_OPTIONS_PER_SELECT,
  };
}

function renderGroupPickPanel(raid, state, groupKey, requestedPage = 0) {
  const available = availableSlots(state).filter((slot) => slot.groupKey === groupKey);
  if (available.length === 0) return null;
  const pageCount = Math.max(1, Math.ceil(available.length / MAX_OPTIONS_PER_SELECT));
  const page = Math.min(Math.max(0, Number(requestedPage) || 0), pageCount - 1);
  const chunk = available.slice(page * MAX_OPTIONS_PER_SELECT, (page + 1) * MAX_OPTIONS_PER_SELECT);
  const options = chunk.map((slot) => optionFromSlot(state, slot));
  const rows = [new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`raid:joinpick:${raid.eventId}`)
      .setPlaceholder(pageCount > 1 ? `Elige tu arma · ${page + 1}/${pageCount}` : 'Elige tu arma')
      .setMinValues(1)
      .setMaxValues(1)
      .addOptions(options)
  )];

  const groupIndex = (state.groups || []).findIndex((group) => group.groupKey === groupKey);
  const buttons = [];
  if (pageCount > 1) {
    buttons.push(
      new ButtonBuilder()
        .setCustomId(`raid:gweaponpage:${raid.eventId}:${groupIndex}:${Math.max(0, page - 1)}`)
        .setLabel('Anterior').setStyle(ButtonStyle.Secondary).setEmoji('⬅️').setDisabled(page === 0),
      new ButtonBuilder()
        .setCustomId(`raid:gweaponpage:${raid.eventId}:${groupIndex}:${Math.min(pageCount - 1, page + 1)}`)
        .setLabel('Siguiente').setStyle(ButtonStyle.Secondary).setEmoji('➡️').setDisabled(page + 1 >= pageCount),
    );
  }
  buttons.push(new ButtonBuilder()
    .setCustomId(`raid:grouppage:${raid.eventId}:0`)
    .setLabel('Volver a grupos').setStyle(ButtonStyle.Secondary));
  rows.push(new ActionRowBuilder().addComponents(buttons));
  return { rows, page, pageCount, total: available.length };
}

function renderGroupPickSelect(raid, state, groupKey) {
  return renderGroupPickPanel(raid, state, groupKey)?.rows[0] || null;
}

function renderWaitlistSelect(raid, state, requestedPage = 0) {
  const weapons = waitlistWeaponChoices(state);
  if (weapons.length === 0) return [];

  const pageCount = Math.max(1, Math.ceil(weapons.length / MAX_OPTIONS_PER_SELECT));
  const page = Math.min(Math.max(0, Number(requestedPage) || 0), pageCount - 1);
  const chunk = weapons.slice(page * MAX_OPTIONS_PER_SELECT, (page + 1) * MAX_OPTIONS_PER_SELECT);
  const options = chunk.map((weapon) => {
    const groups = weapon.groupKeys.length;
    const option = new StringSelectMenuOptionBuilder()
      .setLabel(String(weapon.label || 'Arma').slice(0, 100))
      .setValue(weapon.slotIds[0])
      .setDescription(
        `${groups} grupo${groups === 1 ? '' : 's'} · ${weapon.occupied}/${weapon.capacity} plazas`.slice(0, 100)
      );
    applyEmoji(option, weapon.emoji);
    return option;
  });

  const select = new StringSelectMenuBuilder()
    .setCustomId(`raid:waitpick:${raid.eventId}:${page}`)
    .setPlaceholder(
      (pageCount > 1
        ? `Elige arma(s) · página ${page + 1}/${pageCount}`
        : 'Arma(s) para las que quieres esperar').slice(0, 150)
    )
    .setMinValues(1)
    .setMaxValues(options.length)
    .addOptions(options);
  const rows = [new ActionRowBuilder().addComponents(select)];

  if (pageCount > 1) {
    rows.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`raid:waitpage:${raid.eventId}:${Math.max(0, page - 1)}`)
        .setLabel('Anterior')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('⬅️')
        .setDisabled(page === 0),
      new ButtonBuilder()
        .setCustomId(`raid:waitpage:${raid.eventId}:${Math.min(pageCount - 1, page + 1)}`)
        .setLabel('Siguiente')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('➡️')
        .setDisabled(page + 1 >= pageCount),
    ));
  }
  return rows;
}

function renderAttendanceRows(raid, roster, absentIds, requestedPage = 0) {
  if (roster.length === 0) return [];
  const pageCount = Math.max(1, Math.ceil(roster.length / ATTENDANCE_PAGE_SIZE));
  const page = Math.min(Math.max(0, Number(requestedPage) || 0), pageCount - 1);
  const chunk = roster.slice(page * ATTENDANCE_PAGE_SIZE, (page + 1) * ATTENDANCE_PAGE_SIZE);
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

  const rows = [new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`raid:attpick:${raid.eventId}:${page}`)
      .setPlaceholder(
        (pageCount > 1
          ? `Marca quienes NO asistieron (${page + 1}/${pageCount})`
          : 'Marca quienes NO asistieron').slice(0, 150)
      )
      .setMinValues(0)
      .setMaxValues(options.length)
      .addOptions(options)
  )];

  if (pageCount > 1) {
    rows.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`raid:attpage:${raid.eventId}:${Math.max(0, page - 1)}`)
        .setLabel('Anterior').setStyle(ButtonStyle.Secondary).setEmoji('⬅️').setDisabled(page === 0),
      new ButtonBuilder()
        .setCustomId(`raid:attpage:${raid.eventId}:${Math.min(pageCount - 1, page + 1)}`)
        .setLabel('Siguiente').setStyle(ButtonStyle.Secondary).setEmoji('➡️').setDisabled(page + 1 >= pageCount),
    ));
  }

  rows.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`raid:attdone:${raid.eventId}`)
      .setLabel('Listo')
      .setStyle(ButtonStyle.Success)
      .setEmoji('✅')
  ));
  return rows;
}

module.exports = {
  renderGroupBrowser,
  renderGroupPickPanel,
  renderGroupPickSelect,
  renderWaitlistSelect,
  renderAttendanceRows,
  ATTENDANCE_PAGE_SIZE,
};
