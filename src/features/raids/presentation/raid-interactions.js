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
const { scheduleThreadSync, scheduleRaidVoiceSync } = require('../application/raid-sync-scheduler');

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

async function routeRaidInteraction(interaction) {
  const parsed = parseCustomId(interaction.customId);
  if (!parsed) return false;

  const { action, raidId, extra } = parsed;
  try {
    switch (action) {
      case 'join':
        await handleJoin(interaction, raidId);
        break;
      case 'browse':
        await handleGroupBrowser(interaction, raidId, 0);
        break;
      case 'grouppage':
        await handleGroupBrowser(interaction, raidId, extra);
        break;
      case 'grouppick':
        await handleGroupBrowserPick(interaction, raidId);
        break;
      case 'group':
        await handleGroupPick(interaction, raidId);
        break;
      case 'gweaponpage':
        await handleGroupWeaponPage(interaction, raidId, extra);
        break;
      case 'groupsearch':
        await handleGroupSearchOpen(interaction, raidId);
        break;
      case 'groupsearchsubmit':
        await handleGroupSearchSubmit(interaction, raidId);
        break;
      case 'joinpick':
        await handleJoinPick(interaction, raidId);
        break;
      case 'wait':
        await handleWaitlistOpen(interaction, raidId, extra);
        break;
      case 'waitpage':
        await handleWaitlistOpen(interaction, raidId, extra);
        break;
      case 'waitpick':
        await handleWaitlistPick(interaction, raidId);
        break;
      case 'cannotgo':
        await handleCannotGo(interaction, raidId);
        break;
      case 'looter':
        await handleLooter(interaction, raidId);
        break;
      case 'finish':
        await handleFinish(interaction, raidId);
        break;
      case 'finishok':
        await handleFinishConfirm(interaction, raidId);
        break;
      case 'finishno':
        await handleFinishCancel(interaction);
        break;
      case 'start':
        await handleStartEvent(interaction, raidId);
        break;
      case 'att':
        await handleAttendanceOpen(interaction, raidId);
        break;
      case 'attpick':
        await handleAttendancePick(interaction, raidId, extra);
        break;
      case 'attpage':
        await handleAttendancePage(interaction, raidId, extra);
        break;
      case 'attdone':
        await handleAttendanceDone(interaction, raidId);
        break;
      case 'thdel':
        await handleThreadDelete(interaction, raidId);
        break;
      case 'thdelok':
        await handleThreadDeleteConfirm(interaction, raidId);
        break;
      case 'thdelno':
        await handleThreadDeleteCancel(interaction);
        break;
      case 'full':
        break;
      default:
        return false;
    }
  } catch (e) {
    console.error(`[ERROR] routeRaidInteraction (${action}):`, e);
    const failedRuntime = raidId
      ? raidRegistry.getByRaidId(raidId)
      : raidRegistry.getByMessageId(interaction.message?.id);
    if (failedRuntime) raidRegistry.unregister(failedRuntime.raidId);
    await ephemeralReply(
      interaction,
      '❌ No se pudo guardar el cambio. El raid no se marcó como actualizado; inténtalo de nuevo.'
    );
    return true;
  }

  scheduleThreadSync(raidId, interaction);
  scheduleRaidVoiceSync(raidId, interaction, action);
  return true;
}

module.exports = { routeRaidInteraction };
