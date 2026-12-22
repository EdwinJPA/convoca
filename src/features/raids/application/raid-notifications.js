const raidState = require('../domain/raid-state');
const raidRegistry = require('./raid-registry');
const { createBuildEmbed } = require('../rendering/raid-embeds');
const { client } = require('../../../shared/discord/client');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('raids');

function notifyRaidLeader(raid, guild, message) {
  setImmediate(async () => {
    try {
      if (!raid.leaderId || !guild) return;
      const leader = await guild.members.fetch(raid.leaderId);
      await leader.send({ content: message });
    } catch (e) {
      logger.info(`notifyRaidLeader: no se pudo enviar DM: ${e?.message}`);
    }
  });
}

function notifyPromotedUser(promotion, runtime, guild) {
  setImmediate(async () => {
    try {
      if (!guild) return;
      const member = await guild.members.fetch(promotion.userId);
      await member.send({
        content: `✅ Se liberó un cupo en el raid **#${runtime.raidId}** y fuiste movido automáticamente desde la lista de espera a **${promotion.weaponLabel}**. ¡Buena suerte!`,
      });
    } catch (e) {
      logger.info(`notifyPromotedUser: no se pudo enviar DM a ${promotion.userId}: ${e?.message}`);
    }
  });
}

function sendBuildDm(runtime, slotId, user) {
  setImmediate(async () => {
    try {
      const slot = raidState.findSlot(runtime.raid, slotId);
      if (!slot || !slot.url || !String(slot.url).trim()) return;
      const group = runtime.raid.groups.find((g) => g.groupKey === slot.groupKey);
      const buildEmbed = createBuildEmbed(group?.displayName || slot.groupKey, slot.url, slot.emoji, runtime.templateName);
      const discordUser = await client.users.fetch(user.userId);
      await discordUser.send({ embeds: [buildEmbed] });
    } catch (e) {
      logger.info(`sendBuildDm: no se pudo enviar DM: ${e?.message}`);
    }
  });
}

function markFullNotification(runtime) {
  if (runtime.raid.fullNotificationSent) return false;
  if (!raidState.isRaidFull(runtime.raid)) return false;
  runtime.raid.fullNotificationSent = true;
  return true;
}

function summarizeWeaponLabels(labels, maxLength = 1500) {
  const shown = [];
  let length = 0;
  for (const label of labels || []) {
    const next = String(label || 'Arma');
    const extra = (shown.length > 0 ? 2 : 0) + next.length;
    if (length + extra > maxLength) break;
    shown.push(next);
    length += extra;
  }
  const omitted = Math.max(0, (labels?.length || 0) - shown.length);
  return `${shown.join(', ')}${omitted > 0 ? ` y ${omitted} más` : ''}`;
}

async function afterJoin(runtime, slotId, user, freedSlotIds, guild) {
  let promoted = [];
  if (freedSlotIds && freedSlotIds.length > 0) {
    promoted = raidState.promoteFromWaitlist(runtime.raid, freedSlotIds);
  }
  const becameFull = markFullNotification(runtime);

  await raidRegistry.saveRaid(runtime.raidId);
  await raidRegistry.renderAndEdit(runtime.raidId);

  if (becameFull) {
    notifyRaidLeader(runtime.raid, guild, `🎉 El raid **#${runtime.raidId}** se ha llenado por completo.`);
  }
  for (const promotion of promoted) notifyPromotedUser(promotion, runtime, guild);

  sendBuildDm(runtime, slotId, user);
}

module.exports = { afterJoin, notifyPromotedUser, notifyRaidLeader, sendBuildDm, summarizeWeaponLabels };
