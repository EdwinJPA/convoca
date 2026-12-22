const { MessageFlags } = require('discord.js');
const { getJoinRestrictionReason } = require('../domain/join-policy');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('raids');

async function ephemeralReply(interaction, payload) {
  const data = typeof payload === 'string' ? { content: payload } : payload;
  const withFlag = { ...data, flags: MessageFlags.Ephemeral };
  try {
    if (interaction.deferred || interaction.replied) {
      return await interaction.followUp(withFlag);
    }
    return await interaction.reply(withFlag);
  } catch (e) {
    logger.warn('raidInteractions.ephemeralReply falló:', e?.message);
  }
}

function replyClosed(interaction) {
  return ephemeralReply(interaction, '🔒 Las inscripciones de este evento ya están cerradas.');
}

function replyGone(interaction) {
  return ephemeralReply(interaction, 'No se encontró el evento correspondiente. Puede que ya no exista.');
}

function replyJoinRoleRequired(interaction, raid) {
  if (getJoinRestrictionReason(raid, interaction.member) === 'excluded') {
    return ephemeralReply(
      interaction,
      '⛔ No puedes participar en esta actividad porque el líder te excluyó de este contenido.'
    );
  }
  const roles = [...new Set(Array.isArray(raid?.rolesToJoin) ? raid.rolesToJoin.filter(Boolean) : [])];
  const roleList = roles.map((roleId) => `<@&${roleId}>`).join(', ');
  return ephemeralReply(
    interaction,
    `⛔ No puedes inscribirte en este raid. Necesitas al menos uno de estos roles: ${roleList}.`
  );
}

function joinFailureMessage(reason) {
  switch (reason) {
    case 'slot_full':
      return 'Esta arma ya alcanzó su límite dentro del grupo.';
    case 'group_full':
      return 'No se pueden unir más jugadores a este grupo.';
    case 'disabled':
      return 'Esta opción no está disponible en este raid.';
    case 'not_found':
      return 'No se pudo procesar la selección del arma.';
    case 'already_here':
      return null;
    default:
      return 'No se pudo completar la acción.';
  }
}

function looterFailureMessage(reason) {
  switch (reason) {
    case 'raid_not_full':
      return 'Los looters solo pueden unirse cuando el raid esté completo.';
    case 'looters_full':
      return 'El cupo de looters ya está lleno.';
    case 'no_looters':
      return 'Este raid no tiene sección de looters.';
    default:
      return 'No se pudo completar la acción.';
  }
}

module.exports = {
  replyGone,
  replyClosed,
  replyJoinRoleRequired,
  joinFailureMessage,
  ephemeralReply,
  looterFailureMessage,
};
