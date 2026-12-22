const AuthorizedRole = require('../infrastructure/authorized-role.model');

const getAuthorizedRoles = async (serverId) => {
  try {
    const roles = await AuthorizedRole.find({ serverId }).sort({ addedAt: -1 });
    return roles;
  } catch (error) {
    console.error('[ERROR] Error en getAuthorizedRoles:', error);
    throw error;
  }
};

const isRoleAuthorized = async (roleId, serverId) => {
  try {
    const role = await AuthorizedRole.findOne({ roleId, serverId });
    return !!role;
  } catch (error) {
    console.error('[ERROR] Error en isRoleAuthorized:', error);
    throw error;
  }
};

const isUserAuthorized = async (member, serverId) => {
  try {
    if (member.permissions.has('Administrator')) {
      return true;
    }

    const userRoles = member.roles.cache.map(role => role.id);
    const authorizedRoles = await getAuthorizedRoles(serverId);
    const authorizedRoleIds = authorizedRoles.map(role => role.roleId);
    
    return userRoles.some(roleId => authorizedRoleIds.includes(roleId));
  } catch (error) {
    console.error('[ERROR] Error en isUserAuthorized:', error);
    throw error;
  }
};

const addAuthorizedRole = async (roleId, roleName, serverId, addedBy) => {
  try {
    const existingRole = await AuthorizedRole.findOne({ roleId, serverId });
    if (existingRole) {
      throw new Error('Este rol ya está autorizado para enviar notificaciones.');
    }

    const authorizedRole = new AuthorizedRole({
      roleId,
      roleName,
      serverId,
      addedBy
    });

    const savedRole = await authorizedRole.save();
    return savedRole;
  } catch (error) {
    console.error('[ERROR] Error en addAuthorizedRole:', error);
    throw error;
  }
};

const removeAuthorizedRole = async (roleId, serverId) => {
  try {
    const result = await AuthorizedRole.findOneAndDelete({ roleId, serverId });
    if (!result) {
      throw new Error('Rol no encontrado en la lista de autorizados.');
    }
    return result;
  } catch (error) {
    console.error('[ERROR] Error en removeAuthorizedRole:', error);
    throw error;
  }
};

const clearAuthorizedRoles = async (serverId) => {
  try {
    const result = await AuthorizedRole.deleteMany({ serverId });
    return result;
  } catch (error) {
    console.error('[ERROR] Error en clearAuthorizedRoles:', error);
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

module.exports = {
  getAuthorizedRoles,
  isRoleAuthorized,
  isUserAuthorized,
  addAuthorizedRole,
  removeAuthorizedRole,
  clearAuthorizedRoles,
  syncAuthorizedRoles,
};
