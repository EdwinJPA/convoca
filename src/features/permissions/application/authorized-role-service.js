const AuthorizedRole = require('../infrastructure/authorized-role.model');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('permissions');

const getAuthorizedRoles = async (serverId) => {
  try {
    const roles = await AuthorizedRole.find({ serverId }).sort({ addedAt: -1 });
    return roles;
  } catch (error) {
    logger.error('Error en getAuthorizedRoles:', error);
    throw error;
  }
};

const syncAuthorizedRoles = async ({ serverId, roles, addedBy }) => {
  const selected = Array.from(new Map(
    (roles || []).map((role) => [String(role.id), role])
  ).values());
  const roleIds = selected.map((role) => String(role.id));

  if (selected.length > 0) {
    await AuthorizedRole.bulkWrite(selected.map((role) => ({
      updateOne: {
        filter: { serverId, roleId: String(role.id) },
        update: {
          $set: { roleName: role.name },
          $setOnInsert: { serverId, roleId: String(role.id), addedBy, addedAt: new Date() },
        },
        upsert: true,
      },
    })));
  }

  await AuthorizedRole.deleteMany({
    serverId,
    ...(roleIds.length > 0 ? { roleId: { $nin: roleIds } } : {}),
  });

  return getAuthorizedRoles(serverId);
};

module.exports = { getAuthorizedRoles, syncAuthorizedRoles };
