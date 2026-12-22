const cid = (action, userId, guildId, entityId = '') => `regcfg:${action}:${userId}:${guildId}${entityId ? `:${entityId}` : ''}`;

const parseId = (value) => {
  const [prefix, action, userId, guildId, entityId, extra] = String(value || '').split(':');
  return prefix === 'regcfg' && action && userId && guildId && extra === undefined
    ? { action, userId, guildId, entityId } : null;
};

module.exports = { parseId, cid };
