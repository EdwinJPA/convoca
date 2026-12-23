const raidState = require('../domain/raid-state');
const { getTemplateByName } = require('../../templates/application/template-service');

const WAITLIST_FIELD_NAME = '🕒 Lista de espera';
const CANNOTGO_FIELD_NAME = '🚫 No puedo ir';
const MENTION_RE = /<@!?(\d+)>/;
const LEADING_EMOJI_RE = /^<:[^:]+:\d+>/;
const TRAILING_MENTION_RE = /\s<@!?\d+>$/;

const LOOTERS_PREFIX = '👑 Looters';
const GROUP_FIELD_RE = /\(\d+\/\d+\):/;
const LOOTERS_LIMIT_RE = /\((\d+)\/(\d+)\)/;

const readLines = (field) => {
  const isBlank = typeof field?.value !== 'string' || field.value.replace(/\u200B/g, '').trim() === '';
  return isBlank ? [] : field.value.split('\n').map((line) => line.trim()).filter(Boolean);
};

const readWeaponName = (line) => (TRAILING_MENTION_RE.test(line)
  ? line.replace(LEADING_EMOJI_RE, '').replace(TRAILING_MENTION_RE, '').trim()
  : '');

const readWaitlistWeaponName = (line) => {
  const label = readWeaponName(line);
  return label.endsWith(' —') ? label.slice(0, -1).trim() : '';
};

const findMention = (line) => line.match(MENTION_RE)?.[1] ?? null;

const isLootersField = ({ name }) => typeof name === 'string' && name.startsWith(LOOTERS_PREFIX);

const isGroupField = (field) => typeof field.name === 'string'
  && GROUP_FIELD_RE.test(field.name)
  && !isLootersField(field);

const readUsers = (field) => readLines(field)
  .map(findMention)
  .filter(Boolean)
  .map((userId) => ({ userId, username: null, at: new Date() }));

const readWaitlist = (field, slots) => {
  const entries = new Map();
  for (const line of readLines(field)) {
    const userId = findMention(line);
    if (!userId || entries.has(userId)) continue;
    const weaponName = readWaitlistWeaponName(line);
    const slotIds = weaponName
      ? slots.filter((slot) => slot.weaponName === weaponName).map(({ slotId }) => slotId)
      : [];
    entries.set(userId, { userId, username: null, slotIds, createdAt: new Date() });
  }
  return [...entries.values()];
};

const createOrphanSlot = (groupKey, weaponName, user, position) => ({
  slotId: `orphan~${position}`,
  groupKey,
  itemIndex: -1,
  weaponName,
  label: weaponName,
  emoji: '',
  units: 1,
  url: '',
  disabled: true,
  users: [user],
});

const assignGroupMembers = ({ field, group, slots, orphans }) => {
  const groupSlots = slots
    .filter(({ groupKey }) => groupKey === group.groupKey)
    .sort((a, b) => a.itemIndex - b.itemIndex);
  let discarded = 0;
  for (const line of readLines(field)) {
    const weaponName = readWeaponName(line);
    const userId = findMention(line);
    if (!weaponName || !userId) {
      discarded += 1;
      continue;
    }
    const user = { userId, username: null, joinedAt: new Date() };
    const slot = groupSlots.find((candidate) => candidate.weaponName === weaponName
      && candidate.users.length < candidate.units);
    if (slot) slot.users.push(user);
    else orphans.push(createOrphanSlot(group.groupKey, weaponName, user, orphans.length));
  }
  return discarded;
};

const restoreGroups = (fields, { groups, slots }) => {
  const groupFields = fields.filter(isGroupField);
  const orphans = [];
  const warnings = [];
  let discardedLines = 0;
  [...groups].sort((a, b) => a.order - b.order).forEach((group, position) => {
    const field = groupFields[position];
    if (!field) {
      warnings.push(`grupo ${group.groupKey} ("${group.displayName}") sin field correspondiente en el snapshot`);
      return;
    }
    if (!field.name.includes(group.displayName)) {
      warnings.push(`grupo ${group.groupKey}: displayName no coincide ("${group.displayName}" vs field "${field.name}")`);
    }
    discardedLines += assignGroupMembers({ field, group, slots, orphans });
  });
  if (discardedLines > 0) warnings.push(`${discardedLines} línea(s) del snapshot no se pudieron interpretar y se descartaron`);
  if (orphans.length > 0) warnings.push(`${orphans.length} usuario(s) en arma(s) que ya no existen en el template (slots huérfanos, deshabilitados)`);
  return { orphans, warnings, discardedLines };
};

async function migrateFromSnapshot(raid) {
  const template = await getTemplateByName(raid.templateName, raid.guildId);
  if (!template) return { ok: false, reason: 'template_not_found' };
  const fields = raid.embedSnapshot?.fields || [];
  if (fields.length === 0) return { ok: false, reason: 'empty_snapshot' };

  const findField = (name) => fields.find((field) => field.name === name);
  const leaderId = findMention(findField('Líder de la actividad:')?.value ?? '');
  const lootersField = fields.find(isLootersField);
  const lootersMax = Number(lootersField?.name.match(LOOTERS_LIMIT_RE)?.[2] ?? 0);
  const initial = raidState.buildInitialState({
    template,
    disabledWeapons: raid.disabledWeapons || [],
    lootersMax,
    leaderId,
  });
  const { orphans, warnings, discardedLines } = restoreGroups(fields, initial);

  Object.assign(raid, {
    stateVersion: 2,
    leaderId,
    groups: initial.groups,
    slots: [...initial.slots, ...orphans],
    waitlist: readWaitlist(findField(WAITLIST_FIELD_NAME), initial.slots),
    cannotGo: readUsers(findField(CANNOTGO_FIELD_NAME)),
    looters: { max: lootersMax, users: readUsers(lootersField) },
    fullNotificationSent: false,
  });
  return { ok: true, warnings, discardedLines, orphanCount: orphans.length };
}

module.exports = { migrateFromSnapshot };
