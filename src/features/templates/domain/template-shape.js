function flattenItem(item) {
  const units = parseInt(item?.units ?? item?.quantity, 10);
  return {
    name: item?.name || '',
    label: (item?.label && String(item.label).trim()) || '',
    units: Number.isFinite(units) && units > 0 ? units : 1,
    emoji: item?.emojiId || item?.emoji || '',
    url: item?.url || item?.link || '',
    image: item?.image || '',
  };
}

function getGroupItems(group) {
  if (!group) return [];

  if (Array.isArray(group.data)) {
    return group.data.map((item, index) => ({ index, raw: item, ...flattenItem(item) }));
  }

  if (Array.isArray(group.categories)) {
    const items = [];
    let index = 0;
    for (const category of group.categories) {
      const weapons = Array.isArray(category.weapons) ? category.weapons : [];
      for (const item of weapons) {
        items.push({ index, raw: item, ...flattenItem(item) });
        index++;
      }
    }
    return items;
  }

  if (Array.isArray(group.weapons)) {
    return group.weapons.map((item, index) => ({ index, raw: item, ...flattenItem(item) }));
  }

  return [];
}

function getItemLabel(item) {
  return (item?.label && String(item.label).trim()) || item?.name || '';
}

function computeGroupMaxPlayers(group, disabledIndexes = null) {
  const items = getGroupItems(group);
  const enabled = disabledIndexes ? items.filter((it) => !disabledIndexes.has(it.index)) : items;
  const sum = enabled.reduce((acc, it) => acc + (it.units || 1), 0);

  const explicit = parseInt(group?.max_players, 10);
  if (Number.isFinite(explicit) && explicit > 0) {
    return Math.min(explicit, sum);
  }
  return sum;
}

function normalizeGroupToData(group) {
  if (!group) return group;
  const items = getGroupItems(group);
  const data = items.map((it) => {
    const entry = {
      name: it.name,
      units: it.units,
      emoji: it.emoji,
      url: it.url,
      image: it.image,
    };
    if (it.label) entry.label = it.label;
    return entry;
  });

  const normalized = {
    displayName: group.displayName || group.name || '',
    defaultEmoji: group.defaultEmoji || '⚔️',
    data,
  };
  if (group.max_players !== undefined && group.max_players !== null) {
    normalized.max_players = group.max_players;
  }
  return normalized;
}

module.exports = {
  getGroupItems,
  getItemLabel,
  computeGroupMaxPlayers,
  normalizeGroupToData,
};
