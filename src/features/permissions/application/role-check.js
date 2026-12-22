const { getAuthorizedRoles } = require('./authorized-role-service');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('permissions');

const checkAuthorizedRole = async (interaction) => {
  try {
    if (!interaction.guild || !interaction.member) {
      return false;
    }

    const guildId = interaction.guild.id;
    const authorizedRoles = await getAuthorizedRoles(guildId);

    if (authorizedRoles.length === 0) {
      return false;
    }

    const authorizedRoleIds = authorizedRoles.map(role => role.roleId);
    const hasAuthorizedRole = interaction.member.roles.cache.some(role =>
      authorizedRoleIds.includes(role.id)
    );

    return hasAuthorizedRole;
  } catch (error) {
    logger.error('Error en checkAuthorizedRole:', error);
    return false;
  }
};

const checkAuthorizedAccess = async (interaction) => {
  try {
    if (!interaction.guild || !interaction.member) {
      return false;
    }

    if (interaction.member.permissions.has('Administrator')) {
      return true;
    }

    const hasAuthorizedRole = await checkAuthorizedRole(interaction);
    if (hasAuthorizedRole) {
      return true;
    }

    return false;
  } catch (error) {
    logger.error('Error en checkAuthorizedAccess:', error);
    return false;
  }
};

module.exports = {
  checkAuthorizedRole,
  checkAuthorizedAccess,
};
