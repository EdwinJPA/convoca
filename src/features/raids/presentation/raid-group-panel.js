const {
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} = require('discord.js');
const {
  getEnabledItems,
  getGroupCapacity,
  getGroupItemsFor,
  getGroupMaxPlayers,
  isGroupDisabled,
} = require('../domain/weapon-overrides');
const { applyEmoji } = require('../../../shared/discord/emoji');
const {
  clampPage,
  renderEmoji,
  clamp,
  PAGE_SIZE,
  addPager,
  addLineFields,
} = require('./raid-config-layout');
const { buildId } = require('./raid-config-ids');
const { COLOR, row, button } = require('./raid-config-components');
const { describeWeapon } = require('./raid-weapon-status');

const formatWeaponLine = ({ index, emoji, name, units, disabled }) => {
  const amount = disabled ? `~~×${units}~~` : `×${units}`;
  return `${disabled ? '🚫' : '✅'} \`#${index}\` ${renderEmoji(emoji)} **${name}** ${amount}`;
};

const buildGroupNotes = ({ disabled, capacity, maxPlayers, enabledUnits }) => {
  if (disabled) return [];
  const notes = [];
  if (maxPlayers !== null && enabledUnits > maxPlayers) {
    notes.push(
      `⚠️ La suma de cupos de armas es **${enabledUnits}**, pero el grupo está limitado a **${maxPlayers}**. Sólo entrarán ${maxPlayers} jugadores en total.`,
    );
  }
  if (capacity <= 0) {
    notes.push('⚠️ Todas las armas del grupo están deshabilitadas: el grupo no aparecerá en el raid.');
  }
  return notes;
};

const buildGroupEmbed = (group, status, weapons) => {
  const { disabled, capacity, maxPlayers, enabledUnits } = status;
  const embed = new EmbedBuilder()
    .setTitle(`${renderEmoji(group.defaultEmoji)} ${group.displayName}`)
    .setColor(disabled || capacity <= 0 ? COLOR.disabled : COLOR.enabled)
    .setDescription(disabled
      ? '🚫 **Grupo deshabilitado.** No aparecerá en el embed del raid.'
      : 'Ajusta el cupo del grupo o selecciona un arma para configurarla.')
    .addFields(
      {
        name: 'Cupo del grupo',
        value: `**${capacity}** ${maxPlayers === null ? '_(auto: suma de armas)_' : `_(máximo: ${maxPlayers})_`}`,
        inline: true,
      },
      { name: 'Suma de armas habilitadas', value: `**${enabledUnits}**`, inline: true },
    );
  addLineFields(embed, `Armas (${weapons.length})`, weapons.map(formatWeaponLine), '_Sin armas configuradas._');
  const notes = buildGroupNotes(status);
  if (notes.length > 0) embed.addFields({ name: 'Avisos', value: clamp(notes.join('\n'), 1024), inline: false });
  return embed;
};

const buildWeaponOption = ({ index, emoji, name, units, disabled }) => {
  const option = new StringSelectMenuOptionBuilder()
    .setLabel(clamp(`${disabled ? '🚫 ' : ''}${name}`, 100))
    .setValue(String(index))
    .setDescription(clamp(`#${index} · cupo ${units}${disabled ? ' · deshabilitada' : ''}`, 100));
  applyEmoji(option, emoji);
  return option;
};

const buildWeaponSelector = (pendingId, groupKey, weapons, page) => {
  if (weapons.length === 0) return [];
  const components = [row(
    new StringSelectMenuBuilder()
      .setCustomId(buildId('wpn', pendingId, groupKey, page > 0 ? page : null))
      .setPlaceholder('Selecciona un arma del grupo para configurarla')
      .setMinValues(1)
      .setMaxValues(1)
      .addOptions(weapons.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(buildWeaponOption)),
  )];
  addPager(components, { action: 'wpage', pendingId, groupKey, page, total: weapons.length });
  return components;
};

const buildGroupButtons = (template, pendingId, groupKey, disabled) => {
  const groupKeys = Object.keys(template.weapons || {});
  const homePage = clampPage(groupKeys.indexOf(groupKey) / PAGE_SIZE, groupKeys.length);
  return [
    row(
      button({
        id: buildId('gmax', pendingId, groupKey),
        label: 'Cupo del grupo',
        style: ButtonStyle.Primary,
        emoji: '✏️',
        disabled,
      }),
      button({
        id: buildId('gtoggle', pendingId, groupKey),
        label: disabled ? 'Habilitar grupo' : 'Deshabilitar grupo',
        style: disabled ? ButtonStyle.Success : ButtonStyle.Danger,
        emoji: disabled ? '✅' : '🚫',
      }),
      button({ id: buildId('greset', pendingId, groupKey), label: 'Restablecer grupo', emoji: '♻️' }),
    ),
    row(button({
      id: buildId('home', pendingId, homePage > 0 ? String(homePage) : null),
      label: 'Volver a los grupos',
      emoji: '⬅️',
    })),
  ];
};

const buildGroupPanel = (template, overrides, pendingId, groupKey, page = 0) => {
  const items = getGroupItemsFor(template, groupKey);
  const weapons = items.map((item) => describeWeapon(template, overrides, groupKey, item));
  const status = {
    disabled: isGroupDisabled(overrides, groupKey),
    capacity: getGroupCapacity(template, overrides, groupKey),
    maxPlayers: getGroupMaxPlayers(template, overrides, groupKey),
    enabledUnits: getEnabledItems(template, overrides, groupKey).reduce((total, { units }) => total + units, 0),
  };
  return {
    embeds: [buildGroupEmbed(template.weapons[groupKey], status, weapons)],
    components: [
      ...buildWeaponSelector(pendingId, groupKey, weapons, clampPage(page, weapons.length)),
      ...buildGroupButtons(template, pendingId, groupKey, status.disabled),
    ],
  };
};

module.exports = { buildGroupPanel };
