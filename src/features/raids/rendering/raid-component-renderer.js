const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} = require('discord.js');
const { applyEmoji } = require('../../../shared/discord/emoji');
const { availableSlots, slotOccupancy, raidRoster } = require('../domain/raid-state');

const MAX_OPTIONS_PER_SELECT = 25;
const MAX_ROWS = 5;

function groupDisplayName(state, groupKey) {
  const g = state.groups.find((g) => g.groupKey === groupKey);
  return g ? g.displayName : groupKey;
}

function optionFromSlot(state, slot) {
  const { current, max } = slotOccupancy(state, slot.slotId);
  const groupName = groupDisplayName(state, slot.groupKey);
  const label = slot.label || slot.weaponName || 'Arma';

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

  if (avail.length > 100) {
    return [new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`raid:browse:${raid.eventId}`)
        .setLabel('Buscar plaza')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('🔎')
    )];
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
  buttons.push(raid.voiceChannelId
    ? new ButtonBuilder()
      .setURL(`https://discord.com/channels/${raid.guildId}/${raid.voiceChannelId}`)
      .setLabel('Ir al evento')
      .setStyle(ButtonStyle.Link)
      .setEmoji('🔊')
    : new ButtonBuilder()
      .setCustomId(`raid:start:${raid.eventId}`)
      .setLabel('Iniciar evento')
      .setStyle(ButtonStyle.Success)
      .setEmoji('🔊'));
  return new ActionRowBuilder().addComponents(buttons);
}

function buildThreadDeleteButton(raid) {
  return new ButtonBuilder()
    .setCustomId(`raid:thdel:${raid.eventId}`)
    .setLabel('Eliminar hilo')
    .setStyle(ButtonStyle.Danger)
    .setEmoji('🗑️');
}

function renderThreadDeleteRow(raid) {
  if (!raid?.threadId) return null;
  return new ActionRowBuilder().addComponents(buildThreadDeleteButton(raid));
}

function buildClosedRaidRows(raid, state) {
  const buttons = [];

  if (raid.voiceChannelId) {
    buttons.push(
      new ButtonBuilder()
        .setURL(`https://discord.com/channels/${raid.guildId}/${raid.voiceChannelId}`)
        .setLabel('Ir al evento')
        .setStyle(ButtonStyle.Link)
        .setEmoji('🔊')
    );
  }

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

function renderRaidComponents(raid, state) {
  if (raid.status !== 'active') return buildClosedRaidRows(raid, state);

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

module.exports = {
  renderRaidComponents,
  renderThreadDeleteRow,
  MAX_OPTIONS_PER_SELECT,
  groupDisplayName,
  optionFromSlot,
};
