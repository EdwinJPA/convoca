const { sendDirectMessages } = require('../../../shared/discord/direct-messages');
const {
  consumeNotificationPermit,
  enqueueDmBatch,
  formatRetryAfter,
} = require('../../../shared/discord/notification-limiter');
const { createMassNotificationEmbed } = require('../rendering/raid-embeds');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('raids');

const wantsMassNotification = (draft, roleIds) => Boolean(draft.shouldSendMassDm) && roleIds.length > 0;

const getMassNotificationDelay = (guildId, userId) => {
  const permit = consumeNotificationPermit(guildId, userId);
  return permit.ok ? 0 : formatRetryAfter(permit.retryAfterMs);
};

const notifyRoleMembers = async ({ guild, raid, roleIds, author }) => {
  try {
    await enqueueDmBatch(guild.id, async () => {
      const members = await guild.members.fetch();
      const recipients = members.filter((member) => !member.user.bot
        && roleIds.some((roleId) => member.roles.cache.has(roleId)));
      const notification = createMassNotificationEmbed(
        raid.title,
        guild.name,
        `<t:${raid.eventTimestamp}:F>`,
        author.toString(),
        `https://discord.com/channels/${guild.id}/${raid.channelId}/${raid.messageId}`,
      );
      const { sent, failed } = await sendDirectMessages(recipients.values(), notification);
      logger.info(`Aviso del raid #${raid.eventId}: ${sent} DM enviados, ${failed} fallidos`);
    });
  } catch (error) {
    logger.error(`No se pudo avisar a los roles del raid #${raid.eventId}:`, error);
  }
};

module.exports = { wantsMassNotification, getMassNotificationDelay, notifyRoleMembers };
