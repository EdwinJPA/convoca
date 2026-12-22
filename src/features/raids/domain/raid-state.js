const { getGroupItems, getItemLabel } = require('../../templates/domain/template-shape');
const {
  normalizeOverrides,
  isGroupDisabled,
  isWeaponDisabled,
  getGroupCapacity,
  getWeaponUnits,
} = require('./weapon-overrides');

function buildInitialState({
  template,
  weaponOverrides = null,
  disabledWeapons = [],
  lootersMax = 0,
  leaderId = null,
}) {
  const overrides = normalizeOverrides(weaponOverrides ?? disabledWeapons);
  const groups = [];
  const slots = [];
  let order = 0;

  const entries = Object.entries(template?.weapons || {});
  for (const [groupKey, group] of entries) {
    if (isGroupDisabled(overrides, groupKey)) continue;

    const items = getGroupItems(group);
    const enabledItems = items.filter((it) => !isWeaponDisabled(overrides, groupKey, it.index));
    if (enabledItems.length === 0) continue;

    const maxPlayers = getGroupCapacity(template, overrides, groupKey);
    if (maxPlayers <= 0) continue;

    groups.push({
      groupKey,
      displayName: group.displayName || groupKey,
      emoji: group.defaultEmoji || '',
      maxPlayers,
      order: order++,
    });

    for (const it of enabledItems) {
      slots.push({
        slotId: `${groupKey}~${it.index}`,
        groupKey,
        itemIndex: it.index,
        weaponName: it.name,
        label: getItemLabel(it),
        emoji: it.emoji,
        units: Math.min(getWeaponUnits(template, overrides, groupKey, it.index), maxPlayers),
        url: it.url,
        disabled: false,
        users: [],
      });
    }
  }

  return {
    groups,
    slots,
    waitlist: [],
    cannotGo: [],
    looters: { max: lootersMax || 0, users: [] },
    leaderId,
    fullNotificationSent: false,
  };
}

function findSlot(state, slotId) {
  return state.slots.find((s) => s.slotId === slotId) || null;
}

function findUserSlot(state, userId) {
  return state.slots.find((s) => (s.users || []).some((u) => u.userId === userId)) || null;
}

function slotOccupancy(state, slotId) {
  const slot = findSlot(state, slotId);
  if (!slot) return { current: 0, max: 0 };
  return { current: (slot.users || []).length, max: slot.units };
}

function groupOccupancy(state, groupKey) {
  const group = state.groups.find((g) => g.groupKey === groupKey);
  const current = state.slots
    .filter((s) => s.groupKey === groupKey)
    .reduce((acc, s) => acc + (s.users || []).length, 0);
  return { current, max: group ? group.maxPlayers : 0 };
}

function availableSlots(state) {
  return state.slots.filter((slot) => {
    if (slot.disabled) return false;
    const { current: sc, max: sm } = slotOccupancy(state, slot.slotId);
    if (sc >= sm) return false;
    const group = state.groups.find((g) => g.groupKey === slot.groupKey);
    if (group) {
      const { current: gc } = groupOccupancy(state, slot.groupKey);
      if (gc >= group.maxPlayers) return false;
    }
    return true;
  });
}

function waitlistWeaponKey(slot) {
  const name = String(slot?.weaponName || slot?.label || '')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('es');
  return name || `slot:${slot?.slotId || ''}`;
}

function waitlistWeaponChoices(state) {
  const choices = new Map();
  for (const slot of state?.slots || []) {
    if (slot.disabled) continue;
    const key = waitlistWeaponKey(slot);
    if (!choices.has(key)) {
      choices.set(key, {
        key,
        label: slot.weaponName || slot.label || 'Arma',
        emoji: slot.emoji || '',
        slotIds: [],
        groupKeys: [],
        occupied: 0,
        capacity: 0,
      });
    }
    const choice = choices.get(key);
    choice.slotIds.push(slot.slotId);
    if (!choice.groupKeys.includes(slot.groupKey)) choice.groupKeys.push(slot.groupKey);
    choice.occupied += (slot.users || []).length;
    choice.capacity += Number(slot.units) || 0;
  }
  return [...choices.values()];
}

function expandWaitlistSlotIds(state, selectedSlotIds = []) {
  const selectedKeys = new Set();
  for (const slotId of selectedSlotIds || []) {
    const slot = findSlot(state, slotId);
    if (slot && !slot.disabled) selectedKeys.add(waitlistWeaponKey(slot));
  }
  return waitlistWeaponChoices(state)
    .filter((choice) => selectedKeys.has(choice.key))
    .flatMap((choice) => choice.slotIds);
}

function waitlistPreferenceLabels(state, entry) {
  if (!entry?.slotIds?.length) return [];
  const preferred = new Set(entry.slotIds);
  return waitlistWeaponChoices(state)
    .filter((choice) => choice.slotIds.some((slotId) => preferred.has(slotId)))
    .map((choice) => choice.label);
}

function clearMembership(state, userId) {
  const freedSlotIds = [];
  for (const slot of state.slots) {
    const idx = (slot.users || []).findIndex((u) => u.userId === userId);
    if (idx !== -1) {
      slot.users.splice(idx, 1);
      freedSlotIds.push(slot.slotId);
    }
  }
  state.waitlist = state.waitlist.filter((w) => w.userId !== userId);
  state.cannotGo = state.cannotGo.filter((c) => c.userId !== userId);
  const { ok: wasLooter } = leaveLooter(state, userId);
  return { freedSlotIds, wasLooter };
}

function joinSlot(state, slotId, user) {
  const slot = findSlot(state, slotId);
  if (!slot) return { ok: false, reason: 'not_found' };
  if (slot.disabled) return { ok: false, reason: 'disabled' };

  const alreadyHere = (slot.users || []).some((u) => u.userId === user.userId);
  if (alreadyHere) return { ok: false, reason: 'already_here' };

  const currentSlot = findUserSlot(state, user.userId);
  const sameGroup = !!currentSlot && currentSlot.groupKey === slot.groupKey;

  const { current: slotCurrent, max: slotMax } = slotOccupancy(state, slotId);
  if (slotCurrent >= slotMax) return { ok: false, reason: 'slot_full' };

  const group = state.groups.find((g) => g.groupKey === slot.groupKey);
  if (!sameGroup && group) {
    const { current: groupCurrent } = groupOccupancy(state, slot.groupKey);
    if (groupCurrent >= group.maxPlayers) return { ok: false, reason: 'group_full' };
  }

  const { freedSlotIds } = clearMembership(state, user.userId);
  slot.users.push({ userId: user.userId, username: user.username, joinedAt: new Date() });
  return { ok: true, freedSlotIds };
}

function leaveAll(state, userId) {
  return clearMembership(state, userId);
}

function setCannotGo(state, user) {
  const already = state.cannotGo.some((c) => c.userId === user.userId);
  if (already) return { ok: false, reason: 'already' };
  const { freedSlotIds } = clearMembership(state, user.userId);
  state.cannotGo.push({ userId: user.userId, username: user.username, at: new Date() });
  return { ok: true, freedSlotIds };
}

function removeCannotGo(state, userId) {
  const before = state.cannotGo.length;
  state.cannotGo = state.cannotGo.filter((c) => c.userId !== userId);
  return { ok: state.cannotGo.length !== before };
}

function toggleCannotGo(state, user) {
  const existing = state.cannotGo.find((c) => c.userId === user.userId);
  if (existing) {
    existing.username = user.username;
    existing.at = new Date();
    return { ok: true, toggled: 'updated', freedSlotIds: [] };
  }
  return { ...setCannotGo(state, user), toggled: 'added' };
}

function addToWaitlist(state, user, slotIds = []) {
  const { freedSlotIds } = clearMembership(state, user.userId);
  state.waitlist.push({
    userId: user.userId,
    username: user.username,
    slotIds: slotIds || [],
    createdAt: new Date(),
  });
  return { ok: true, freedSlotIds };
}

function removeFromWaitlist(state, userId) {
  const before = state.waitlist.length;
  state.waitlist = state.waitlist.filter((w) => w.userId !== userId);
  return { ok: state.waitlist.length !== before };
}

function isRaidFull(state) {
  const hasSlots = state.slots.some((s) => !s.disabled);
  if (!hasSlots) return false;
  return availableSlots(state).length === 0;
}

function joinLooter(state, user) {
  if (!state.looters || !state.looters.max) return { ok: false, reason: 'no_looters' };
  if (!isRaidFull(state)) return { ok: false, reason: 'raid_not_full' };
  const already = state.looters.users.some((u) => u.userId === user.userId);
  if (already) return { ok: false, reason: 'already' };
  if (state.looters.users.length >= state.looters.max) return { ok: false, reason: 'looters_full' };
  const { freedSlotIds } = clearMembership(state, user.userId);
  state.looters.users.push({ userId: user.userId, username: user.username, at: new Date() });
  return { ok: true, freedSlotIds };
}

function leaveLooter(state, userId) {
  const users = state.looters?.users;
  if (!users) return { ok: false };
  const idx = users.findIndex((u) => u.userId === userId);
  if (idx === -1) return { ok: false };
  users.splice(idx, 1);
  return { ok: true };
}

function kickUser(state, userId) {
  const { freedSlotIds, wasLooter } = clearMembership(state, userId);
  return { wasInSlot: freedSlotIds.length > 0, freedSlotIds, wasLooter };
}

function promoteFromWaitlist(state, freedSlotIds) {
  const promoted = [];
  const freed = (freedSlotIds || []).map((slotId) => findSlot(state, slotId)).filter(Boolean);
  const freedIds = new Set(freed.map((slot) => slot.slotId));
  const freedGroups = new Set(freed.map((slot) => slot.groupKey));

  for (let vacancy = 0; vacancy < freed.length; vacancy += 1) {
    const candidates = [...(state.waitlist || [])]
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    const available = availableSlots(state)
      .filter((slot) => freedIds.has(slot.slotId) || freedGroups.has(slot.groupKey))
      .sort((a, b) => Number(!freedIds.has(a.slotId)) - Number(!freedIds.has(b.slotId)));

    let match = null;
    for (const candidate of candidates) {
      const slot = available.find(
        (availableSlot) => !candidate.slotIds?.length || candidate.slotIds.includes(availableSlot.slotId)
      );
      if (slot) {
        match = { candidate, slot };
        break;
      }
    }
    if (!match) break;

    const joined = joinSlot(state, match.slot.slotId, {
      userId: match.candidate.userId,
      username: match.candidate.username,
    });
    if (!joined.ok) continue;
    promoted.push({
      userId: match.candidate.userId,
      slotId: match.slot.slotId,
      weaponLabel: match.slot.label || match.slot.weaponName,
    });
  }

  return promoted;
}

function countActiveParticipants(state) {
  return state.slots.reduce((acc, s) => acc + (s.users || []).length, 0);
}

function raidRoster(state) {
  const roster = [];
  const index = new Map();

  const order = new Map((state.groups || []).map((g) => [g.groupKey, g.order]));
  const slots = [...(state.slots || [])].sort(
    (a, b) =>
      (order.get(a.groupKey) ?? 0) - (order.get(b.groupKey) ?? 0) || a.itemIndex - b.itemIndex
  );

  for (const slot of slots) {
    for (const u of slot.users || []) {
      if (index.has(u.userId)) continue;
      const entry = {
        userId: u.userId,
        username: u.username || '',
        slotId: slot.slotId,
        groupKey: slot.groupKey,
        label: slot.label || slot.weaponName || '',
        emoji: slot.emoji || '',
        isLooter: false,
      };
      index.set(u.userId, entry);
      roster.push(entry);
    }
  }

  for (const u of state.looters?.users || []) {
    const existing = index.get(u.userId);
    if (existing) {
      existing.isLooter = true;
      continue;
    }
    const entry = {
      userId: u.userId,
      username: u.username || '',
      slotId: null,
      groupKey: null,
      label: 'Looter',
      emoji: '',
      isLooter: true,
    };
    index.set(u.userId, entry);
    roster.push(entry);
  }

  return roster;
}

function getAbsentIds(state) {
  return new Set((state.attendance?.absent || []).map((a) => a.userId));
}

function attendanceReport(state) {
  const roster = raidRoster(state);
  const absentIds = getAbsentIds(state);
  return {
    attended: roster.filter((r) => !absentIds.has(r.userId)),
    absent: roster.filter((r) => absentIds.has(r.userId)),
  };
}

function applyAbsenceSelection(state, { pageUserIds = [], selectedUserIds = [], actorId = null }) {
  const roster = raidRoster(state);
  const byId = new Map(roster.map((r) => [r.userId, r]));
  const position = new Map(roster.map((r, i) => [r.userId, i]));

  const page = new Set(pageUserIds.filter((id) => byId.has(id)));
  const chosen = new Set(selectedUserIds.filter((id) => page.has(id)));

  const previous = new Map((state.attendance?.absent || []).map((a) => [a.userId, a]));
  const untouched = [...previous.values()].filter((a) => !page.has(a.userId) && byId.has(a.userId));
  const fromPage = [...chosen].map(
    (id) => previous.get(id) || { userId: id, username: byId.get(id).username, at: new Date() }
  );

  const absent = [...untouched, ...fromPage].sort(
    (a, b) => (position.get(a.userId) ?? 0) - (position.get(b.userId) ?? 0)
  );

  if (!state.attendance) state.attendance = { absent: [] };
  state.attendance.absent = absent;
  state.attendance.updatedBy = actorId;
  state.attendance.updatedAt = new Date();
  if (typeof state.markModified === 'function') state.markModified('attendance');

  return { attended: roster.length - absent.length, absent: absent.length };
}

function participantMentions(state) {
  const ids = new Set();
  for (const slot of state.slots) for (const u of slot.users || []) ids.add(u.userId);
  return Array.from(ids).map((id) => `<@${id}>`);
}

function canManageRaid(raid, member) {
  if (!raid || !member) return false;
  if (raid.leaderId && member.id === raid.leaderId) return true;
  return member.permissions?.has?.('Administrator') === true;
}

module.exports = {
  buildInitialState,
  findSlot,
  findUserSlot,
  slotOccupancy,
  groupOccupancy,
  availableSlots,
  waitlistWeaponKey,
  waitlistWeaponChoices,
  expandWaitlistSlotIds,
  waitlistPreferenceLabels,
  joinSlot,
  leaveAll,
  setCannotGo,
  removeCannotGo,
  toggleCannotGo,
  addToWaitlist,
  removeFromWaitlist,
  isRaidFull,
  joinLooter,
  leaveLooter,
  kickUser,
  promoteFromWaitlist,
  countActiveParticipants,
  participantMentions,
  canManageRaid,
  raidRoster,
  getAbsentIds,
  attendanceReport,
  applyAbsenceSelection,
};
