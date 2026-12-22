const raidRegistry = require('../application/raid-registry');
const { handleJoin, handleJoinPick } = require('./raid-join-handlers');
const {
  handleGroupBrowser,
  handleGroupBrowserPick,
  handleGroupPick,
  handleGroupWeaponPage,
  handleGroupSearchOpen,
  handleGroupSearchSubmit,
} = require('./raid-group-browser-handlers');
const { handleWaitlistOpen, handleWaitlistPick } = require('./raid-waitlist-handlers');
const { handleCannotGo, handleLooter } = require('./raid-availability-handlers');
const {
  handleFinish,
  handleFinishConfirm,
  handleFinishCancel,
  handleStartEvent,
} = require('./raid-lifecycle-handlers');
const {
  handleAttendanceOpen,
  handleAttendancePick,
  handleAttendancePage,
  handleAttendanceDone,
} = require('./raid-attendance-handlers');
const {
  handleThreadDelete,
  handleThreadDeleteConfirm,
  handleThreadDeleteCancel,
} = require('./raid-thread-handlers');
const { ephemeralReply } = require('./raid-replies');
const { scheduleThreadSync, scheduleVoiceSync } = require('../application/raid-sync-scheduler');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('raids');

function parseCustomId(customId) {
  if (customId.startsWith('raid:')) {
    const parts = customId.split(':');
    return { action: parts[1], raidId: parts[2] || null, extra: parts.slice(3).join(':') || null };
  }
  if (customId.startsWith('weapons-')) return { action: 'join', raidId: null, extra: null };
  if (customId.startsWith('raid_waitlist_weapons-')) return { action: 'waitpick', raidId: null, extra: null };
  if (customId.startsWith('raid_waitlist-')) return { action: 'wait', raidId: null, extra: null };
  if (customId.startsWith('raid_cannotgo-')) return { action: 'cannotgo', raidId: null, extra: null };
  if (customId.startsWith('raid_looter-')) return { action: 'looter', raidId: null, extra: null };
  return null;
}

const MEMBERSHIP_ACTIONS = new Set(['join', 'joinpick', 'waitpick', 'cannotgo', 'looter']);

const ignore = async () => {};

const ACTIONS = new Map(Object.entries({
  join: handleJoin,
  joinpick: handleJoinPick,
  browse: (interaction, raidId) => handleGroupBrowser(interaction, raidId, 0),
  grouppage: handleGroupBrowser,
  grouppick: handleGroupBrowserPick,
  group: handleGroupPick,
  gweaponpage: handleGroupWeaponPage,
  groupsearch: handleGroupSearchOpen,
  groupsearchsubmit: handleGroupSearchSubmit,
  wait: handleWaitlistOpen,
  waitpage: handleWaitlistOpen,
  waitpick: handleWaitlistPick,
  cannotgo: handleCannotGo,
  looter: handleLooter,
  start: handleStartEvent,
  finish: handleFinish,
  finishok: handleFinishConfirm,
  finishno: handleFinishCancel,
  att: handleAttendanceOpen,
  attpick: handleAttendancePick,
  attpage: handleAttendancePage,
  attdone: handleAttendanceDone,
  thdel: handleThreadDelete,
  thdelok: handleThreadDeleteConfirm,
  thdelno: handleThreadDeleteCancel,
  full: ignore,
}));

const discardUnsavedState = (raidId, messageId) => {
  const runtime = raidId ? raidRegistry.getByRaidId(raidId) : raidRegistry.getByMessageId(messageId);
  if (runtime) raidRegistry.unregister(runtime.raidId);
};

async function routeRaidInteraction(interaction) {
  const parsed = parseCustomId(interaction.customId);
  const handle = parsed && ACTIONS.get(parsed.action);
  if (!handle) return false;

  const { action, raidId, extra } = parsed;
  try {
    await handle(interaction, raidId, extra);
  } catch (error) {
    logger.error(`routeRaidInteraction (${action}):`, error);
    discardUnsavedState(raidId, interaction.message?.id);
    await ephemeralReply(
      interaction,
      '❌ No se pudo guardar el cambio. El raid no se marcó como actualizado; inténtalo de nuevo.',
    );
    return true;
  }

  scheduleThreadSync(raidId, interaction);
  if (MEMBERSHIP_ACTIONS.has(action)) scheduleVoiceSync(raidId, interaction);
  return true;
}

module.exports = { routeRaidInteraction };
