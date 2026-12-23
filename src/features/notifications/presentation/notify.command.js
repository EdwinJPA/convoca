const {
  SlashCommandBuilder,
  InteractionContextType,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  PermissionFlagsBits,
} = require('discord.js');
const { brandFooter } = require('../../../config/brand');
const { checkAuthorizedRole } = require('../../permissions/application/role-check');
const { generateShortId } = require('../../../shared/short-id');
const { UserError, isUserError } = require('../../../shared/user-error');
const { sendDirectMessages } = require('../../../shared/discord/direct-messages');
const NotifyEvent = require('../infrastructure/notify-event.model');
const { logDatabaseError } = require('../../../shared/logging');
const {
  consumeNotificationPermit,
  enqueueDmBatch,
  formatRetryAfter,
} = require('../../../shared/discord/notification-limiter');
const { pluralize } = require('../../../shared/format');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('notifications');

const NOTIFY_ID_LENGTH = 8;
const MAX_FIELD_LENGTH = 1020;

const formatMembers = (userIds) => (userIds.length > 0
  ? userIds.map((id) => `<@${id}>`).join('\n').slice(0, MAX_FIELD_LENGTH)
  : '*(nadie aún)*');

function buildNotifyEmbed({ message, hora, createdBy, attending, not_attending: notAttending, totalMembers }) {
  const unanswered = Math.max(0, totalMembers - attending.length - notAttending.length);
  return new EmbedBuilder()
    .setTitle('📢 Notificación de actividad')
    .setColor('#00FFFF')
    .setDescription(
      `**Mensaje:**\n${message}\n\n**Hora:**\n${hora} UTC\n\n**Organizado por:** <@${createdBy}>`,
    )
    .addFields(
      { name: `✅ Asistirán (${attending.length})`, value: formatMembers(attending) },
      { name: `❌ No asistirán (${notAttending.length})`, value: formatMembers(notAttending) },
      { name: `⏳ Sin responder (${unanswered})`, value: '\u200b' },
    )
    .setFooter(brandFooter())
    .setTimestamp();
}

function buildNotifyButtons(notifyId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`notify_attending-${notifyId}`)
      .setLabel('✅ Asistiré')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`notify_notattending-${notifyId}`)
      .setLabel('❌ No asistiré')
      .setStyle(ButtonStyle.Danger),
  );
}

function buildDmEmbed({ message, hora, createdBy }, guildName, messageUrl) {
  const embed = new EmbedBuilder()
    .setTitle('📢 Nueva actividad del gremio')
    .setColor('#00FFFF')
    .setDescription(`**Mensaje:**\n${message}\n\n**Hora:**\n${hora} UTC`)
    .addFields(
      { name: '🏰 Servidor', value: guildName, inline: true },
      { name: '👤 Organizado por', value: `<@${createdBy}>`, inline: true },
    )
    .setFooter(brandFooter())
    .setTimestamp();

  if (messageUrl) {
    embed.addFields({ name: '🔗 Ver en el canal', value: `[Ir al mensaje](${messageUrl})`, inline: true });
  }

  return embed;
}

const assertCanNotify = async (interaction) => {
  const canNotify = interaction.member.permissions.has(PermissionFlagsBits.Administrator)
    || await checkAuthorizedRole(interaction);
  if (!canNotify) {
    throw new UserError('No tienes permisos para usar este comando. Solo pueden hacerlo los administradores y los roles configurados con `/setup`.');
  }
};

const assertWithinLimit = (guildId, userId) => {
  const permit = consumeNotificationPermit(guildId, userId);
  if (!permit.ok) {
    throw new UserError(`⏳ Las notificaciones masivas están en espera para evitar abuso. Inténtalo de nuevo en ${formatRetryAfter(permit.retryAfterMs)} minuto(s).`);
  }
};

const fetchHumans = async (guild) => {
  let members = guild.members.cache;
  try {
    members = await guild.members.fetch();
  } catch (error) {
    logger.warn('notify: no se pudo obtener la lista completa de miembros:', error);
  }
  return members.filter((member) => !member.user.bot);
};

const publish = async (channel, event) => {
  try {
    return await channel.send({
      embeds: [buildNotifyEmbed(event)],
      components: [buildNotifyButtons(event.notifyId)],
    });
  } catch (error) {
    logger.error('notify: no se pudo publicar en el canal:', error);
    throw new UserError('❌ No se pudo publicar la notificación en este canal.');
  }
};

const saveOrRetract = async (event, message) => {
  event.messageId = message.id;
  try {
    await event.save();
  } catch (error) {
    logDatabaseError('notify save', error);
    try {
      await message.delete();
    } catch { }
    throw new UserError(`❌ No se pudo guardar la notificación y se retiró para evitar respuestas que se perderían (ID: \`${event.notifyId}\`).`);
  }
};

const sendToMembers = async (interaction, { event, recipients, messageUrl }) => {
  try {
    const embed = buildDmEmbed(event, interaction.guild.name, messageUrl);
    await enqueueDmBatch(interaction.guild.id, async () => {
      const { sent, failed } = await sendDirectMessages(recipients.values(), { embeds: [embed] });
      logger.info(`notify #${event.notifyId}: ${sent} DM enviados, ${failed} fallidos`);
    });
  } catch (error) {
    logger.error(`notify #${event.notifyId}: no se pudieron enviar los DM:`, error);
  }
};

const createNotification = async (interaction) => {
  const { channel, guild, options, user } = interaction;
  await assertCanNotify(interaction);
  const roles = ['rol_1', 'rol_2', 'rol_3'].map((name) => options.getRole(name)).filter(Boolean);
  if (roles.length > 0) assertWithinLimit(guild.id, user.id);

  const members = await fetchHumans(guild);
  const event = new NotifyEvent({
    notifyId: generateShortId(NOTIFY_ID_LENGTH),
    guildId: guild.id,
    channelId: channel.id,
    createdBy: user.id,
    message: options.getString('mensaje'),
    hora: options.getString('hora'),
    totalMembers: members.size,
    attending: [],
    not_attending: [],
  });
  const message = await publish(channel, event);
  await saveOrRetract(event, message);
  if (roles.length === 0) return `✅ Notificación publicada correctamente (ID: \`${event.notifyId}\`).`;

  const recipients = members.filter((member) => roles.some(({ id }) => member.roles.cache.has(id)));
  void sendToMembers(interaction, { event, recipients, messageUrl: message.url });
  const roleNames = roles.map(({ name }) => `**@${name}**`).join(', ');
  return `✅ Notificación publicada (ID: \`${event.notifyId}\`). Enviando DMs a ${roleNames} (${pluralize(recipients.size, 'usuario', 'usuarios')})…`;
};

const execute = async (interaction) => {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    await interaction.editReply({ content: await createNotification(interaction) });
  } catch (error) {
    if (!isUserError(error)) throw error;
    await interaction.editReply({ content: error.message });
  }
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('notify')
    .setContexts(InteractionContextType.Guild)
    .setDescription('Crea una notificación de actividad en este canal')
    .addStringOption((opt) =>
      opt.setName('mensaje').setDescription('Mensaje de la notificación').setRequired(true),
    )
    .addStringOption((opt) =>
      opt
        .setName('hora')
        .setDescription('Hora del evento en UTC (formato HH:MM, ej: 21:00)')
        .setRequired(true),
    )
    .addRoleOption((opt) =>
      opt
        .setName('rol_1')
        .setDescription('Primer rol al que enviar DM (opcional)')
        .setRequired(false),
    )
    .addRoleOption((opt) =>
      opt.setName('rol_2').setDescription('Segundo rol al que enviar DM (opcional)').setRequired(false),
    )
    .addRoleOption((opt) =>
      opt.setName('rol_3').setDescription('Tercer rol al que enviar DM (opcional)').setRequired(false),
    ),

  execute,
  buildNotifyEmbed,
  buildNotifyButtons,
};
