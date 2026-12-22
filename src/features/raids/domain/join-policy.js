function getJoinRestrictionReason(raid, member) {
  const memberRoles = member?.roles?.cache;
  const excludedRoleIds = Array.isArray(raid?.excludedRoleIds) ? raid.excludedRoleIds.filter(Boolean) : [];
  if (excludedRoleIds.length > 0 && memberRoles && typeof memberRoles.has === 'function'
    && excludedRoleIds.some((roleId) => memberRoles.has(roleId))) return 'excluded';

  const allowedRoleIds = [...new Set(Array.isArray(raid?.rolesToJoin) ? raid.rolesToJoin.filter(Boolean) : [])];
  if (allowedRoleIds.length === 0) return null;

  if (!memberRoles || typeof memberRoles.has !== 'function') return 'role_required';
  return allowedRoleIds.some((roleId) => memberRoles.has(roleId)) ? null : 'role_required';
}

function canJoinRaid(raid, member) {
  return getJoinRestrictionReason(raid, member) === null;
}

function isAssociatedWithRaid(raid, userId) {
  return (raid?.slots || []).some((slot) => (slot.users || []).some((user) => user.userId === userId))
    || (raid?.waitlist || []).some((user) => user.userId === userId)
    || (raid?.cannotGo || []).some((user) => user.userId === userId)
    || (raid?.looters?.users || []).some((user) => user.userId === userId);
}

module.exports = { canJoinRaid, getJoinRestrictionReason, isAssociatedWithRaid };
