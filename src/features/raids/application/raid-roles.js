const resolveMentionableRoles = (guild, roleIds) => {
  const valid = [];
  const missing = [];
  for (const roleId of Array.isArray(roleIds) ? roleIds : []) {
    const target = guild?.roles?.cache?.get(roleId) ? valid : missing;
    target.push(roleId);
  }
  return { valid, missing };
};

const resolveRaidRoles = (guild, draft) => {
  const notify = resolveMentionableRoles(guild, draft.finalNotificationRoles);
  const join = resolveMentionableRoles(guild, draft.finalJoinRoles);
  const excluded = resolveMentionableRoles(guild, draft.excludedRoleIds);
  const warnings = [
    [notify.missing, 'rol(es) ya no existen y no se mencionaron'],
    [join.missing, 'rol(es) de inscripción ya no existen y se omitieron'],
    [excluded.missing, 'rol(es) excluidos ya no existen y se omitieron'],
  ]
    .filter(([missing]) => missing.length > 0)
    .map(([missing, description]) => `${missing.length} ${description}`);
  return { notify: notify.valid, join: join.valid, excluded: excluded.valid, warnings };
};

module.exports = { resolveMentionableRoles, resolveRaidRoles };
