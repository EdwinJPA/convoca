const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const raidState = require('../domain/raid-state');
const {
  renderGroupPickSelect,
  renderGroupBrowser,
  renderGroupPickPanel,
} = require('../rendering/raid-panel-renderer');
const { getOrLoadRuntime } = require('../application/raid-lifecycle');
const { replyGone, replyClosed, ephemeralReply } = require('./raid-replies');

async function handleGroupPick(interaction, raidId) {
  const runtime = await getOrLoadRuntime({ raidId, messageId: interaction.message?.id, guild: interaction.guild });
  if (!runtime) return replyGone(interaction);
  if (runtime.raid.status !== 'active') return replyClosed(interaction);

  const groupKey = interaction.values[0];
  const row = renderGroupPickSelect(runtime.raid, runtime.raid, groupKey);
  if (!row) return ephemeralReply(interaction, 'Ese grupo ya no tiene cupos disponibles.');
  await ephemeralReply(interaction, { content: 'Elige tu arma dentro del grupo:', components: [row] });
}

const normalizeGroupSearch = (value) => String(value || '')
  .normalize('NFD')
  .replace(/\p{Diacritic}/gu, '')
  .trim()
  .toLocaleLowerCase('es');

function groupBrowserPayload(runtime, requestedPage = 0, filteredGroupKeys = null, query = '') {
  const browser = renderGroupBrowser(runtime.raid, runtime.raid, requestedPage, filteredGroupKeys);
  if (browser.rows.length === 0) {
    return {
      content: query
        ? `No quedan grupos con plazas que coincidan con **${String(query).slice(0, 100)}**.`
        : 'No quedan grupos con plazas disponibles.',
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`raid:grouppage:${runtime.raidId}:0`)
          .setLabel('Ver todos').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`raid:groupsearch:${runtime.raidId}`)
          .setLabel('Buscar de nuevo').setStyle(ButtonStyle.Primary).setEmoji('🔎')
      )],
    };
  }

  const detail = Array.isArray(filteredGroupKeys)
    ? `Encontré **${browser.total}** grupo(s) para **${String(query).slice(0, 100)}**.${browser.truncated ? ' Se muestran los primeros 25; escribe algo más específico.' : ''}`
    : `Elige un grupo con plazas. Página **${browser.page + 1}/${browser.pageCount}** · **${browser.total}** grupo(s) disponibles.`;
  return { content: detail, components: browser.rows };
}

async function handleGroupBrowser(interaction, raidId, requestedPage = 0) {
  const runtime = await getOrLoadRuntime({ raidId, messageId: interaction.message?.id, guild: interaction.guild });
  if (!runtime) return replyGone(interaction);
  if (runtime.raid.status !== 'active') return replyClosed(interaction);
  const payload = groupBrowserPayload(runtime, requestedPage);
  if ((interaction.customId || '').startsWith('raid:grouppage:')) return interaction.update(payload);
  return ephemeralReply(interaction, payload);
}

async function handleGroupBrowserPick(interaction, raidId) {
  const runtime = await getOrLoadRuntime({ raidId, messageId: null, guild: interaction.guild });
  if (!runtime) return interaction.update({ content: 'No se encontró el evento correspondiente.', components: [] });
  if (runtime.raid.status !== 'active') return interaction.update({ content: '🔒 Las inscripciones de este evento ya están cerradas.', components: [] });
  const groupKey = interaction.values[0];
  const panel = renderGroupPickPanel(runtime.raid, runtime.raid, groupKey);
  if (!panel) return interaction.update({ content: 'Ese grupo ya no tiene plazas disponibles.', components: [] });
  return interaction.update({
    content: `Elige tu arma en **${runtime.raid.groups.find((group) => group.groupKey === groupKey)?.displayName || groupKey}**:`,
    components: panel.rows,
  });
}

async function handleGroupWeaponPage(interaction, raidId, extra) {
  const runtime = await getOrLoadRuntime({ raidId, messageId: null, guild: interaction.guild });
  if (!runtime) return interaction.update({ content: 'No se encontró el evento correspondiente.', components: [] });
  if (runtime.raid.status !== 'active') return interaction.update({ content: '🔒 Las inscripciones de este evento ya están cerradas.', components: [] });
  const [groupIndexText, pageText] = String(extra || '').split(':');
  const group = runtime.raid.groups[Number(groupIndexText)];
  if (!group) return interaction.update({ content: 'Ese grupo ya no existe.', components: [] });
  const panel = renderGroupPickPanel(runtime.raid, runtime.raid, group.groupKey, Number(pageText));
  if (!panel) return interaction.update({ content: 'Ese grupo ya no tiene plazas disponibles.', components: [] });
  return interaction.update({ content: `Elige tu arma en **${group.displayName || group.groupKey}**:`, components: panel.rows });
}

async function handleGroupSearchOpen(interaction, raidId) {
  const runtime = await getOrLoadRuntime({ raidId, messageId: null, guild: interaction.guild });
  if (!runtime) return replyGone(interaction);
  if (runtime.raid.status !== 'active') return replyClosed(interaction);
  return interaction.showModal(new ModalBuilder()
    .setCustomId(`raid:groupsearchsubmit:${runtime.raidId}`)
    .setTitle('Buscar grupo')
    .addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId('query')
        .setLabel('Nombre o parte del nombre')
        .setPlaceholder('Ej: DPS 24, healer, tanque')
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setMinLength(1)
        .setMaxLength(100)
    )));
}

async function handleGroupSearchSubmit(interaction, raidId) {
  const runtime = await getOrLoadRuntime({ raidId, messageId: null, guild: interaction.guild });
  if (!runtime) return interaction.update({ content: 'No se encontró el evento correspondiente.', components: [] });
  if (runtime.raid.status !== 'active') return interaction.update({ content: '🔒 Las inscripciones de este evento ya están cerradas.', components: [] });
  const query = interaction.fields.getTextInputValue('query');
  const normalized = normalizeGroupSearch(query);
  const available = new Set(raidState.availableSlots(runtime.raid).map((slot) => slot.groupKey));
  const matches = runtime.raid.groups
    .filter((group) => available.has(group.groupKey))
    .filter((group) => normalizeGroupSearch(group.displayName || group.groupKey).includes(normalized))
    .map((group) => group.groupKey);

  if (matches.length === 1) {
    const group = runtime.raid.groups.find((candidate) => candidate.groupKey === matches[0]);
    const panel = renderGroupPickPanel(runtime.raid, runtime.raid, matches[0]);
    if (panel) {
      return interaction.update({
        content: `Elige tu arma en **${group?.displayName || matches[0]}**:`,
        components: panel.rows,
      });
    }
  }
  return interaction.update(groupBrowserPayload(runtime, 0, matches, query));
}

module.exports = {
  handleGroupBrowser,
  handleGroupBrowserPick,
  handleGroupPick,
  handleGroupWeaponPage,
  handleGroupSearchOpen,
  handleGroupSearchSubmit,
};
