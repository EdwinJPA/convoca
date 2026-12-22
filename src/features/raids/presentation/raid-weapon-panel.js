const { ButtonStyle, EmbedBuilder } = require('discord.js');
const {
  getGroupCapacity,
  getGroupItemsFor,
  isGroupDisabled,
} = require('../domain/weapon-overrides');
const { renderEmoji, PAGE_SIZE } = require('./raid-config-layout');
const { buildId } = require('./raid-config-ids');
const { COLOR, row, button } = require('./raid-config-components');
const { describeWeapon } = require('./raid-weapon-status');

const buildDuplicatesField = (weapon, weapons, capacity) => {
  const duplicates = weapons.filter(({ name }) => name === weapon.name);
  if (duplicates.length < 2) return [];
  const detail = duplicates
    .map(({ index, units, disabled }) => `${disabled ? '🚫' : '✅'} #${index} ×${units}`)
    .join(' · ');
  const enabledUnits = duplicates
    .filter(({ disabled }) => !disabled)
    .reduce((total, { units }) => total + units, 0);
  return [{
    name: 'Entradas repetidas de esta arma',
    value: `${detail}\n**Cupo combinado habilitado: ${Math.min(enabledUnits, capacity)}**`,
    inline: false,
  }];
};

const buildLimitField = ({ units, disabled }, capacity, groupDisabled) => {
  if (disabled || groupDisabled || units <= capacity) return [];
  return [{
    name: '⚠️ Limitada por el grupo',
    value: `El cupo del arma (**${units}**) supera la capacidad del grupo (**${capacity}**). Sólo podrán inscribirse **${capacity}** jugadores.`,
    inline: false,
  }];
};

const buildWeaponEmbed = ({ weapon, weapons, group, groupDisabled, capacity }) => {
  const groupNotice = groupDisabled
    ? '\n\n🚫 El grupo completo está deshabilitado; estos ajustes no tendrán efecto hasta que lo habilites.'
    : '';
  return new EmbedBuilder()
    .setTitle(`${renderEmoji(weapon.emoji)} ${weapon.name}`)
    .setColor(weapon.disabled || groupDisabled ? COLOR.disabled : COLOR.enabled)
    .setDescription(`Arma **#${weapon.index}** del grupo **${group.displayName}**.${groupNotice}`)
    .addFields(
      { name: 'Estado', value: weapon.disabled ? '🚫 Deshabilitada' : '✅ Habilitada', inline: true },
      { name: 'Cupo del arma', value: `**${weapon.units}**`, inline: true },
      { name: 'Cupo del grupo', value: `**${capacity}**`, inline: true },
      ...buildLimitField(weapon, capacity, groupDisabled),
      ...buildDuplicatesField(weapon, weapons, capacity),
    );
};

const buildWeaponButtons = (pendingId, groupKey, { index, disabled }, position) => [
  row(
    button({
      id: buildId('wunits', pendingId, groupKey, index),
      label: 'Cambiar cupo',
      style: ButtonStyle.Primary,
      emoji: '✏️',
      disabled,
    }),
    button({
      id: buildId('wtoggle', pendingId, groupKey, index),
      label: disabled ? 'Habilitar arma' : 'Deshabilitar arma',
      style: disabled ? ButtonStyle.Success : ButtonStyle.Danger,
      emoji: disabled ? '✅' : '🚫',
    }),
    button({ id: buildId('wreset', pendingId, groupKey, index), label: 'Restablecer arma', emoji: '♻️' }),
  ),
  row(
    button({
      id: buildId('gback', pendingId, groupKey, Math.floor(position / PAGE_SIZE) || null),
      label: 'Volver al grupo',
      emoji: '⬅️',
    }),
    button({ id: buildId('home', pendingId), label: 'Volver a los grupos', emoji: '🏠' }),
  ),
];

const buildWeaponPanel = (template, overrides, pendingId, groupKey, weaponIndex) => {
  const weapons = getGroupItemsFor(template, groupKey)
    .map((item) => describeWeapon(template, overrides, groupKey, item));
  const position = weapons.findIndex(({ index }) => index === Number(weaponIndex));
  const weapon = weapons[position];
  return {
    embeds: [buildWeaponEmbed({
      weapon,
      weapons,
      group: template.weapons[groupKey],
      groupDisabled: isGroupDisabled(overrides, groupKey),
      capacity: getGroupCapacity(template, overrides, groupKey),
    })],
    components: buildWeaponButtons(pendingId, groupKey, weapon, position),
  };
};

module.exports = { buildWeaponPanel };
