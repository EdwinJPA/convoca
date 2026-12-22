const { getWeaponLabel, getWeaponUnits, isWeaponDisabled } = require('../domain/weapon-overrides');

const describeWeapon = (template, overrides, groupKey, item) => ({
  index: item.index,
  emoji: item.emoji,
  name: getWeaponLabel(item),
  units: getWeaponUnits(template, overrides, groupKey, item.index),
  disabled: isWeaponDisabled(overrides, groupKey, item.index),
});

module.exports = { describeWeapon };
