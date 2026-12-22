const PREFIX = 'raidcfg';
const encodePart = (value) => String(value).replace(/%/g, '%25').replace(/-/g, '%2D');
const decodePart = (value) => String(value).replace(/%2D/gi, '-').replace(/%25/gi, '%');

const buildId = (action, pendingId, groupKey, weaponIndex) => {
  const parts = [PREFIX, action, pendingId];
  if (groupKey !== undefined && groupKey !== null) parts.push(encodePart(groupKey));
  if (weaponIndex !== undefined && weaponIndex !== null) parts.push(encodePart(weaponIndex));
  return parts.join('-');
};

const parseId = (customId) => {
  if (typeof customId !== 'string' || !customId.startsWith(`${PREFIX}-`)) return null;
  const [, action, pendingId, groupKey, weaponIndex] = customId.split('-');
  if (!action || !pendingId) return null;
  return {
    action,
    pendingId,
    groupKey: groupKey ? decodePart(groupKey) : null,
    weaponIndex: weaponIndex !== undefined ? parseInt(weaponIndex, 10) : null,
  };
};

module.exports = { PREFIX, buildId, parseId };
