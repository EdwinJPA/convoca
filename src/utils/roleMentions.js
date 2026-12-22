const MAX_ROLE_SELECT_VALUES = 25;
const MAX_MENTION_ROLES_PER_MESSAGE = 100;

const ROLE_MENTION_REGEX = /<@&(\d{17,20})>/g;
const SNOWFLAKE_REGEX = /^\d{17,20}$/;

function cleanToken(token) {
  return token
    .trim()
    .replace(/^["'`]|["'`]$/g, '')
    .replace(/^@/, '')
    .trim();
}

function tokenize(input) {
  const mentionIds = [];
  const remainder = input.replace(ROLE_MENTION_REGEX, (_match, id) => {
    mentionIds.push(id);
    return ' ';
  });

  const rawTokens = remainder.includes(',')
    ? remainder.split(',')
    : remainder.split(/\s+/);

  const tokens = rawTokens.map(cleanToken).filter((token) => token.length > 0);

  return { mentionIds, tokens };
}

function resolveRoleToken(token, guild) {
  if (SNOWFLAKE_REGEX.test(token)) {
    return guild.roles.cache.get(token) || null;
  }

  const needle = token.toLowerCase();

  const exact = guild.roles.cache.find((role) => role.name.toLowerCase() === needle);
  if (exact) return exact;

  const partial = guild.roles.cache.filter((role) => role.name.toLowerCase().includes(needle));
  return partial.size === 1 ? partial.first() : null;
}

function parseRolesToNotify(input, guild) {
  const result = { roleIds: [], unresolved: [], blockedEveryone: false };

  if (!input || typeof input !== 'string' || !input.trim()) return result;

  const { mentionIds, tokens } = tokenize(input);
  const seen = new Set();

  const push = (roleId) => {
    if (seen.has(roleId)) return;
    if (roleId === guild.id) {
      result.blockedEveryone = true;
      return;
    }
    seen.add(roleId);
    result.roleIds.push(roleId);
  };

  for (const id of mentionIds) {
    const role = guild.roles.cache.get(id);
    if (role) push(role.id);
    else result.unresolved.push(`<@&${id}>`);
  }

  for (const token of tokens) {
    const role = resolveRoleToken(token, guild);
    if (role) push(role.id);
    else result.unresolved.push(token);
  }

  return result;
}

function buildRoleMentionBatches(roleIds, options = {}) {
  const contentLimit = options.contentLimit || 2000;
  const rolesPerMessage = options.rolesPerMessage || MAX_MENTION_ROLES_PER_MESSAGE;
  const uniqueRoleIds = [...new Set(Array.isArray(roleIds) ? roleIds : [])]
    .map(String)
    .filter((id) => SNOWFLAKE_REGEX.test(id));
  const batches = [];
  let batchIds = [];
  let content = '';

  for (const roleId of uniqueRoleIds) {
    const mention = `<@&${roleId}>`;
    const nextContent = content ? `${content} ${mention}` : mention;
    if (batchIds.length > 0 && (batchIds.length >= rolesPerMessage || nextContent.length > contentLimit)) {
      batches.push({ roleIds: batchIds, content });
      batchIds = [];
      content = '';
    }
    batchIds.push(roleId);
    content = content ? `${content} ${mention}` : mention;
  }

  if (batchIds.length > 0) batches.push({ roleIds: batchIds, content });
  return batches;
}

function buildRolesAutocompleteChoices(value, guild) {
  const raw = typeof value === 'string' ? value : '';
  const lastComma = raw.lastIndexOf(',');
  const prefix = lastComma === -1 ? '' : `${raw.slice(0, lastComma + 1)} `;
  const search = (lastComma === -1 ? raw : raw.slice(lastComma + 1)).trim().replace(/^@/, '').toLowerCase();

  const alreadyPicked = new Set(parseRolesToNotify(prefix, guild).roleIds);

  const choices = [];
  for (const role of guild.roles.cache.values()) {
    if (choices.length >= 25) break;
    if (role.id === guild.id) continue;
    if (alreadyPicked.has(role.id)) continue;
    if (search && !role.name.toLowerCase().includes(search)) continue;

    const nextValue = `${prefix}${role.name}`;
    if (nextValue.length > 100) continue;

    choices.push({ name: nextValue.length > 100 ? role.name : nextValue, value: nextValue });
  }

  return choices;
}

module.exports = {
  MAX_ROLE_SELECT_VALUES,
  MAX_MENTION_ROLES_PER_MESSAGE,
  parseRolesToNotify,
  buildRoleMentionBatches,
  buildRolesAutocompleteChoices,
};
