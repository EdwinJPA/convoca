const RaidEvent = require('../infrastructure/raid-event.model');
const { generateShortId } = require('../../../shared/short-id');
const { buildInitialState } = require('../domain/raid-state');
const { emptyOverrides, toDisabledWeapons } = require('../domain/weapon-overrides');

const STATE_VERSION = 2;
const RAID_ID_LENGTH = 6;

const createRaidFromDraft = (draft, roles, channelId) => {
  const weaponOverrides = draft.weaponOverrides || emptyOverrides();
  const state = buildInitialState({
    template: draft.template,
    weaponOverrides,
    lootersMax: draft.looters || 0,
    leaderId: draft.user.id,
  });
  return new RaidEvent({
    eventId: generateShortId(RAID_ID_LENGTH),
    guildId: draft.guildId,
    channelId,
    templateName: draft.templateName,
    title: draft.title || draft.template.title,
    description: draft.description || draft.template.description,
    time: draft.time,
    eventTimestamp: draft.eventTimestamp,
    color: draft.color || null,
    image: draft.image || null,
    reminder: draft.finalReminder || null,
    rolesToNotify: roles.notify,
    rolesToJoin: roles.join,
    excludedRoleIds: roles.excluded,
    voiceVisibilityRoleId: draft.voiceVisibilityRoleId || null,
    voiceCategoryId: draft.voiceCategoryId || null,
    leaderId: draft.user.id,
    threadEnabled: Boolean(draft.threadEnabled),
    threadId: null,
    stateVersion: STATE_VERSION,
    groups: state.groups,
    slots: state.slots,
    waitlist: [],
    cannotGo: [],
    looters: state.looters,
    fullNotificationSent: false,
    disabledWeapons: toDisabledWeapons(weaponOverrides),
    weaponOverrides,
    status: 'active',
  });
};

const rebuildWeapons = (raid, draft) => {
  const state = buildInitialState({
    template: draft.template,
    weaponOverrides: draft.weaponOverrides,
    lootersMax: draft.looters || 0,
    leaderId: raid.leaderId,
  });
  Object.assign(raid, {
    groups: state.groups,
    slots: state.slots,
    waitlist: state.waitlist,
    cannotGo: state.cannotGo,
    looters: state.looters,
    fullNotificationSent: false,
    disabledWeapons: toDisabledWeapons(draft.weaponOverrides),
    weaponOverrides: draft.weaponOverrides,
  });
};

const applyDraftToRaid = (raid, draft, roles, { weaponsChanged }) => {
  Object.assign(raid, {
    title: draft.title || draft.template.title || raid.title,
    description: draft.description ?? draft.template.description ?? '',
    time: draft.time,
    eventTimestamp: draft.eventTimestamp,
    color: draft.color || null,
    image: draft.image || null,
    imageSpacerUrl: null,
    reminder: draft.finalReminder || null,
    rolesToNotify: roles.notify,
    rolesToJoin: roles.join,
    excludedRoleIds: roles.excluded,
    threadEnabled: Boolean(raid.threadId || draft.threadEnabled),
  });
  if (!raid.looters) raid.looters = { max: 0, users: [] };
  raid.looters.max = draft.looters || 0;
  if (weaponsChanged) rebuildWeapons(raid, draft);
};

module.exports = { createRaidFromDraft, applyDraftToRaid };
