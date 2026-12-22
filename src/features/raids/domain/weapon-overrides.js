const { getGroupItems, getItemLabel } = require('../../templates/domain/template-shape');

const emptyOverrides = () => ({ groups: {} });

const toPositiveInt = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? Math.trunc(value) : parseInt(String(value).trim(), 10);
  if (isNaN(parsed) || parsed <= 0) return null;
  return parsed;
};

const ensureGroup = (overrides, groupKey) => {
  if (!overrides.groups[groupKey]) {
    overrides.groups[groupKey] = { disabled: false, maxPlayers: null, weapons: {} };
  }
  const group = overrides.groups[groupKey];
  if (!group.weapons || typeof group.weapons !== 'object') group.weapons = {};
  return group;
};

const ensureWeapon = (overrides, groupKey, index) => {
  const group = ensureGroup(overrides, groupKey);
  const key = String(index);
  if (!group.weapons[key]) {
    group.weapons[key] = { disabled: false, units: null };
  }
  return group.weapons[key];
};

const fromDisabledWeapons = (list) => {
  const overrides = emptyOverrides();
  if (!Array.isArray(list)) return overrides;

  for (const raw of list) {
    if (typeof raw !== 'string') continue;
    const parts = raw.split('~');
    if (parts[0] === 'group' && parts[1]) {
      ensureGroup(overrides, parts[1]).disabled = true;
    } else if (parts[0] === 'weapon' && parts[1] && parts[2] !== undefined) {
      ensureWeapon(overrides, parts[1], parts[2]).disabled = true;
    }
  }
  return overrides;
};

const normalizeOverrides = (raw) => {
  if (!raw) return emptyOverrides();
  if (Array.isArray(raw)) return fromDisabledWeapons(raw);

  const source = typeof raw.toObject === 'function' ? raw.toObject() : raw;
  const rawGroups = source && typeof source.groups === 'object' && source.groups ? source.groups : null;
  if (!rawGroups) return emptyOverrides();

  const overrides = emptyOverrides();
  for (const [groupKey, rawGroup] of Object.entries(rawGroups)) {
    if (!rawGroup || typeof rawGroup !== 'object') continue;

    const group = ensureGroup(overrides, groupKey);
    group.disabled = !!rawGroup.disabled;
    group.maxPlayers = toPositiveInt(rawGroup.maxPlayers);

    const rawWeapons = rawGroup.weapons && typeof rawGroup.weapons === 'object' ? rawGroup.weapons : {};
    for (const [index, rawWeapon] of Object.entries(rawWeapons)) {
      if (!rawWeapon || typeof rawWeapon !== 'object') continue;
      const weapon = ensureWeapon(overrides, groupKey, index);
      weapon.disabled = !!rawWeapon.disabled;
      weapon.units = toPositiveInt(rawWeapon.units);
    }
  }
  return overrides;
};

const resetGroup = (overrides, groupKey) => {
  delete overrides.groups[groupKey];
};

const toDisabledWeapons = (overrides) => {
  const result = [];
  const groups = overrides?.groups || {};
  for (const [groupKey, group] of Object.entries(groups)) {
    if (!group) continue;
    if (group.disabled) result.push(`group~${groupKey}`);
    for (const [index, weapon] of Object.entries(group.weapons || {})) {
      if (weapon?.disabled) result.push(`weapon~${groupKey}~${index}`);
    }
  }
  return result;
};

const isGroupDisabled = (overrides, groupKey) => !!overrides?.groups?.[groupKey]?.disabled;

const isWeaponDisabled = (overrides, groupKey, index) =>
  !!overrides?.groups?.[groupKey]?.weapons?.[String(index)]?.disabled;

const getGroupItemsFor = (template, groupKey) => getGroupItems(template?.weapons?.[groupKey]);

const getWeaponLabel = (item) => getItemLabel(item) || 'Arma';

const getWeaponUnits = (template, overrides, groupKey, index) => {
  const override = toPositiveInt(overrides?.groups?.[groupKey]?.weapons?.[String(index)]?.units);
  if (override !== null) return override;
  const item = getGroupItemsFor(template, groupKey).find((it) => it.index === Number(index));
  return toPositiveInt(item?.units) ?? 1;
};

const getGroupMaxPlayers = (template, overrides, groupKey) => {
  const override = toPositiveInt(overrides?.groups?.[groupKey]?.maxPlayers);
  if (override !== null) return override;
  return toPositiveInt(template?.weapons?.[groupKey]?.max_players);
};

const getEnabledItems = (template, overrides, groupKey) => {
  const enabled = [];
  for (const item of getGroupItemsFor(template, groupKey)) {
    if (isWeaponDisabled(overrides, groupKey, item.index)) continue;
    enabled.push({
      index: item.index,
      item,
      name: getWeaponLabel(item),
      units: getWeaponUnits(template, overrides, groupKey, item.index),
    });
  }
  return enabled;
};

const getGroupCapacity = (template, overrides, groupKey) => {
  if (isGroupDisabled(overrides, groupKey)) return 0;
  const enabledSum = getEnabledItems(template, overrides, groupKey)
    .reduce((acc, entry) => acc + entry.units, 0);
  const maxPlayers = getGroupMaxPlayers(template, overrides, groupKey);
  return maxPlayers === null ? enabledSum : Math.min(maxPlayers, enabledSum);
};

const isGroupVisible = (template, overrides, groupKey) =>
  getGroupCapacity(template, overrides, groupKey) > 0;

const getWeaponLimit = (template, overrides, groupKey, index) => {
  if (isWeaponDisabled(overrides, groupKey, index)) return 0;
  return Math.min(
    getWeaponUnits(template, overrides, groupKey, index),
    getGroupCapacity(template, overrides, groupKey)
  );
};

const describeOverrides = (template, overrides) => {
  const lines = [];
  for (const [groupKey, group] of Object.entries(overrides?.groups || {})) {
    const templateGroup = template?.weapons?.[groupKey];
    if (!templateGroup) continue;
    const groupName = templateGroup.displayName || groupKey;
    const items = getGroupItemsFor(template, groupKey);

    if (group.disabled) {
      lines.push(`🚫 Grupo **${groupName}** deshabilitado`);
      continue;
    }
    if (group.maxPlayers !== null && group.maxPlayers !== undefined) {
      lines.push(`✏️ **${groupName}**: cupo del grupo → **${group.maxPlayers}**`);
    }
    for (const [index, weapon] of Object.entries(group.weapons || {})) {
      const item = items.find((it) => it.index === Number(index));
      if (!item) continue;
      const name = getWeaponLabel(item);
      if (weapon.disabled) {
        lines.push(`🚫 **${groupName}** › ${name} deshabilitada`);
      } else if (weapon.units !== null && weapon.units !== undefined) {
        lines.push(`✏️ **${groupName}** › ${name}: cupo → **${weapon.units}**`);
      }
    }
  }
  return lines;
};

const getTotalCapacity = (template, overrides) =>
  Object.keys(template?.weapons || {})
    .reduce((acc, groupKey) => acc + getGroupCapacity(template, overrides, groupKey), 0);

module.exports = {
  emptyOverrides,
  normalizeOverrides,
  fromDisabledWeapons,
  toDisabledWeapons,
  ensureGroup,
  ensureWeapon,
  resetGroup,
  isGroupDisabled,
  isWeaponDisabled,
  getGroupItemsFor,
  getWeaponLabel,
  getWeaponUnits,
  getGroupMaxPlayers,
  getEnabledItems,
  getGroupCapacity,
  isGroupVisible,
  getWeaponLimit,
  describeOverrides,
  getTotalCapacity,
  toPositiveInt,
};
