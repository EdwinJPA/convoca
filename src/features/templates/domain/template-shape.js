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

module.exports = { getGroupItems, getItemLabel };
