const { buildOverviewPanel, buildGroupPanel, buildWeaponPanel } = require('./raid-config-panels');
const { MAX_ROLE_SELECT_VALUES } = require('../../../shared/discord/role-mentions');

const panelOptions = (pending, page = 0) => ({
  page,
  draft: pending,
  mode: pending.mode || 'create',
  weaponsLocked: !!pending.weaponsLocked,
  maxRoleSelectValues: MAX_ROLE_SELECT_VALUES,
});

const overviewFor = (pending, pendingId, page = 0) => buildOverviewPanel(
  pending.template,
  pending.weaponOverrides,
  pendingId,
  panelOptions(pending, page)
);

const groupFor = (pending, pendingId, groupKey, page = 0) => buildGroupPanel(
  pending.template,
  pending.weaponOverrides,
  pendingId,
  groupKey,
  page,
  panelOptions(pending)
);

const weaponFor = (pending, pendingId, groupKey, weaponIndex) => buildWeaponPanel(
  pending.template,
  pending.weaponOverrides,
  pendingId,
  groupKey,
  weaponIndex,
  panelOptions(pending)
);

module.exports = { overviewFor, groupFor, weaponFor };
