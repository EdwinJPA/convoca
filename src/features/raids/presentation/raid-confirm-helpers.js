const { logDiscordError } = require('../../../shared/logging');

async function safeInteractionUpdate(interaction, payload) {
  try {
    if ((interaction.deferred || interaction.replied) && typeof interaction.editReply === 'function') {
      await interaction.editReply(payload);
    } else {
      await interaction.update(payload);
    }
    return true;
  } catch (error) {
    logDiscordError('raid: no se pudo actualizar el mensaje privado del líder', error);
    return false;
  }
}

function resolveMentionableRoles(guild, roleIds) {
  const valid = [];
  const missing = [];

  for (const roleId of Array.isArray(roleIds) ? roleIds : []) {
    if (guild?.roles?.cache?.get(roleId)) valid.push(roleId);
    else missing.push(roleId);
  }

  return { valid, missing };
}

module.exports = { resolveMentionableRoles, safeInteractionUpdate };
