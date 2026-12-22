const toUnits = (value) => {
  const units = Number.parseInt(value, 10);
  return units > 0 ? units : 1;
};

const cleanLabel = (label) => (label ? String(label).trim() : '');

const firstText = (...values) => values.find(Boolean) || '';

const flattenItem = (item, index) => {
  const source = item ?? {};
  return {
    index,
    raw: item,
    name: firstText(source.name),
    label: cleanLabel(source.label),
    units: toUnits(source.units ?? source.quantity),
    emoji: firstText(source.emojiId, source.emoji),
    url: firstText(source.url, source.link),
    image: firstText(source.image),
  };
};

const getRawItems = (group) => {
  if (Array.isArray(group?.data)) return group.data;
  if (Array.isArray(group?.categories)) {
    return group.categories.flatMap(({ weapons }) => (Array.isArray(weapons) ? weapons : []));
  }
  return Array.isArray(group?.weapons) ? group.weapons : [];
};

const getGroupItems = (group) => getRawItems(group).map(flattenItem);

const getItemLabel = (item) => cleanLabel(item?.label) || item?.name || '';

module.exports = { getGroupItems, getItemLabel };
