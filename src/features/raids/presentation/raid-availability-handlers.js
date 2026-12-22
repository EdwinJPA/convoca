const raidState = require('../domain/raid-state');
const raidRegistry = require('../application/raid-registry');
const { safeDeferUpdate } = require('../../../shared/discord/interaction');
const { getOrLoadRuntime } = require('../application/raid-lifecycle');
const {
  replyGone,
  replyClosed,
  replyJoinRoleRequired,
  ephemeralReply,
  looterFailureMessage,
} = require('./raid-replies');
const { isAssociatedWithRaid, canJoinRaid } = require('../domain/join-policy');
const { notifyPromotedUser } = require('../application/raid-notifications');

async function handleCannotGo(interaction, raidId) {
  await safeDeferUpdate(interaction);
  const runtime = await getOrLoadRuntime({ raidId, messageId: interaction.message?.id, guild: interaction.guild });
  if (!runtime) return replyGone(interaction);
  if (runtime.raid.status !== 'active') return replyClosed(interaction);
  if (!isAssociatedWithRaid(runtime.raid, interaction.user.id) && !canJoinRaid(runtime.raid, interaction.member)) {
    return replyJoinRoleRequired(interaction, runtime.raid);
  }

  const user = { userId: interaction.user.id, username: interaction.user.username };

  await raidRegistry.withRaidLock(runtime.raidId, async () => {
    if (runtime.raid.status !== 'active') {
      await replyClosed(interaction);
      return;
    }
    const result = raidState.toggleCannotGo(runtime.raid, user);
    let promoted = [];
    if (result.toggled === 'added' && result.freedSlotIds && result.freedSlotIds.length > 0) {
      promoted = raidState.promoteFromWaitlist(runtime.raid, result.freedSlotIds);
    }
    await raidRegistry.saveRaid(runtime.raidId);
    await raidRegistry.renderAndEdit(runtime.raidId);
    for (const promotion of promoted) notifyPromotedUser(promotion, runtime, interaction.guild);
  });
}

async function handleLooter(interaction, raidId) {
  await safeDeferUpdate(interaction);
  const runtime = await getOrLoadRuntime({ raidId, messageId: interaction.message?.id, guild: interaction.guild });
  if (!runtime) return replyGone(interaction);
  if (runtime.raid.status !== 'active') return replyClosed(interaction);

  const user = { userId: interaction.user.id, username: interaction.user.username };
  const already = (runtime.raid.looters?.users || []).some((u) => u.userId === user.userId);
  if (!already && !canJoinRaid(runtime.raid, interaction.member)) {
    return replyJoinRoleRequired(interaction, runtime.raid);
  }

  await raidRegistry.withRaidLock(runtime.raidId, async () => {
    if (runtime.raid.status !== 'active') {
      await replyClosed(interaction);
      return;
    }
    const isAlreadyLooter = (runtime.raid.looters?.users || []).some((u) => u.userId === user.userId);
    const result = isAlreadyLooter ? raidState.leaveLooter(runtime.raid, user.userId) : raidState.joinLooter(runtime.raid, user);
    if (!result.ok) {
      if (!isAlreadyLooter) {
        await ephemeralReply(interaction, looterFailureMessage(result.reason));
      }
      return;
    }
    let promoted = [];
    if (result.freedSlotIds && result.freedSlotIds.length > 0) {
      promoted = raidState.promoteFromWaitlist(runtime.raid, result.freedSlotIds);
    }
    await raidRegistry.saveRaid(runtime.raidId);
    await raidRegistry.renderAndEdit(runtime.raidId);
    for (const promotion of promoted) notifyPromotedUser(promotion, runtime, interaction.guild);
  });
}

module.exports = { handleCannotGo, handleLooter };
