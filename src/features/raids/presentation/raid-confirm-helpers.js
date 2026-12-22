const { logDiscordError } = require('../../../shared/logging');

const isAcknowledged = (interaction) => Boolean(interaction.deferred || interaction.replied);

const safeInteractionUpdate = async (interaction, payload) => {
  try {
    if (isAcknowledged(interaction) && typeof interaction.editReply === 'function') {
      await interaction.editReply(payload);
    } else {
      await interaction.update(payload);
    }
    return true;
  } catch (error) {
    logDiscordError('raid: no se pudo actualizar el mensaje privado del líder', error);
    return false;
  }
};

const acknowledgeConfirmation = async (interaction) => {
  if (isAcknowledged(interaction) || typeof interaction.deferUpdate !== 'function') return true;
  try {
    await interaction.deferUpdate();
    return true;
  } catch (error) {
    logDiscordError('raid: no se pudo reconocer la confirmación', error);
    return false;
  }
};

const formatWarnings = (warnings) => (warnings.length > 0 ? ` (${warnings.join('; ')})` : '');

module.exports = { acknowledgeConfirmation, formatWarnings, safeInteractionUpdate };
