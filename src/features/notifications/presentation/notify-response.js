const NotifyEvent = require('../infrastructure/notify-event.model');
const { logDatabaseError, logDiscordError } = require('../../../shared/logging');
const { buildNotifyButtons, buildNotifyEmbed } = require('./notify.command');

const ATTENDING_PREFIX = 'notify_attending-';
const NOT_ATTENDING_PREFIX = 'notify_notattending-';

const isNotifyResponse = ({ customId }) => customId.startsWith(ATTENDING_PREFIX)
  || customId.startsWith(NOT_ATTENDING_PREFIX);

async function handleNotifyResponse(interaction) {
  if (interaction.deferred || interaction.replied) return;
  const { customId } = interaction;
  const isAttending = customId.startsWith(ATTENDING_PREFIX);
  const notifyId = customId.substring(
    isAttending ? ATTENDING_PREFIX.length : NOT_ATTENDING_PREFIX.length,
  );
  const userId = interaction.user.id;

  const target = isAttending ? 'attending' : 'not_attending';
  let event;
  try {
    const found = await NotifyEvent.findOneAndUpdate(
      { notifyId },
      { $pull: { attending: userId, not_attending: userId } },
      { new: true },
    );
    if (!found) {
      return interaction.reply({
        content: '❌ Esta notificación ya no está disponible.',
        ephemeral: true,
      });
    }
    event = await NotifyEvent.findOneAndUpdate(
      { notifyId },
      { $addToSet: { [target]: userId } },
      { new: true },
    ) || found;
  } catch (e) {
    logDatabaseError(`handleNotifyResponse save #${notifyId}`, e);
    return interaction.reply({ content: '❌ Error al guardar tu respuesta.', ephemeral: true });
  }

  const updatedEmbed = buildNotifyEmbed(
    event.message,
    event.hora,
    event.createdBy,
    event.attending,
    event.not_attending,
    event.totalMembers,
  );
  const buttons = buildNotifyButtons(notifyId);

  try {
    await interaction.update({ embeds: [updatedEmbed], components: [buttons] });
  } catch (e) {
    logDiscordError(`handleNotifyResponse update #${notifyId}`, e);
    try {
      await interaction.reply({ content: '⚠️ Tu respuesta fue guardada pero no se pudo actualizar el embed.', ephemeral: true });
    } catch { }
    return;
  }

  const replyText = isAttending
    ? '✅ Has confirmado tu asistencia.'
    : '❌ Has indicado que no podrás asistir.';
  try {
    await interaction.followUp({ content: replyText, ephemeral: true });
  } catch { }
}

module.exports = { handleNotifyResponse, isNotifyResponse };
