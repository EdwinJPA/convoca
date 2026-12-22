const { UserError } = require('../../../shared/user-error');
const {
  emptyOverrides,
  ensureGroup,
  ensureWeapon,
  resetGroup,
  toPositiveInt,
} = require('../domain/weapon-overrides');
const { buildGroupMaxModal, buildWeaponUnitsModal } = require('./raid-config-modals');
const { groupFor, overviewFor, weaponFor } = require('./raid-draft-panels');

const showGroup = ({ interaction, draft, draftId, groupKey }, page) => (
  interaction.update(groupFor(draft, draftId, groupKey, page))
);

const showWeapon = ({ interaction, draft, draftId, groupKey, weaponIndex }) => (
  interaction.update(weaponFor(draft, draftId, groupKey, weaponIndex))
);

const showGroupPage = (context) => showGroup(context, context.weaponIndex);

const withExistingWeapon = (handle) => (context) => {
  const { draft, groupKey, weaponIndex } = context;
  const weapon = draft.template.weapons[groupKey]?.data?.[weaponIndex];
  return weapon ? handle(context) : showGroup(context);
};

const selectGroup = ({ interaction, draft, draftId }) => {
  const [groupKey] = interaction.values || [];
  const panel = draft.template.weapons?.[groupKey]
    ? groupFor(draft, draftId, groupKey)
    : overviewFor(draft, draftId);
  return interaction.update(panel);
};

const selectWeapon = (context) => {
  const { interaction, draft, groupKey } = context;
  const weaponIndex = Number.parseInt(interaction.values?.[0], 10);
  return draft.template.weapons[groupKey].data?.[weaponIndex]
    ? showWeapon({ ...context, weaponIndex })
    : showGroupPage(context);
};

const toggleGroup = (context) => {
  const group = ensureGroup(context.draft.weaponOverrides, context.groupKey);
  group.disabled = !group.disabled;
  return showGroup(context);
};

const restoreGroup = (context) => {
  resetGroup(context.draft.weaponOverrides, context.groupKey);
  return showGroup(context);
};

const restoreAll = ({ interaction, draft, draftId }) => {
  draft.weaponOverrides = emptyOverrides();
  return interaction.update(overviewFor(draft, draftId));
};

const askGroupLimit = ({ interaction, draft, draftId, groupKey }) => interaction.showModal(
  buildGroupMaxModal(draft.template, draft.weaponOverrides, draftId, groupKey),
);

const readLimit = (value, message) => {
  const limit = toPositiveInt(value);
  if (limit === null) throw new UserError(message);
  return limit;
};

const saveGroupLimit = (context) => {
  const value = context.interaction.fields.getTextInputValue('value').trim();
  const maxPlayers = value === ''
    ? null
    : readLimit(value, 'El cupo del grupo debe ser un número mayor a 0 (o vacío para usar el del template).');
  ensureGroup(context.draft.weaponOverrides, context.groupKey).maxPlayers = maxPlayers;
  return showGroup(context);
};

const toggleWeapon = (context) => {
  const weapon = ensureWeapon(context.draft.weaponOverrides, context.groupKey, context.weaponIndex);
  weapon.disabled = !weapon.disabled;
  return showWeapon(context);
};

const restoreWeapon = (context) => {
  const { draft, groupKey, weaponIndex } = context;
  delete draft.weaponOverrides.groups?.[groupKey]?.weapons?.[String(weaponIndex)];
  return showWeapon(context);
};

const askWeaponUnits = ({ interaction, draft, draftId, groupKey, weaponIndex }) => interaction.showModal(
  buildWeaponUnitsModal(draft.template, draft.weaponOverrides, draftId, groupKey, weaponIndex),
);

const saveWeaponUnits = (context) => {
  const value = context.interaction.fields.getTextInputValue('value').trim();
  const disabled = value === '0';
  const units = disabled
    ? null
    : readLimit(value, 'El cupo del arma debe ser un número mayor o igual a 0 (0 la deshabilita).');
  const weapon = ensureWeapon(context.draft.weaponOverrides, context.groupKey, context.weaponIndex);
  Object.assign(weapon, { disabled, units });
  return showWeapon(context);
};

module.exports = {
  navigationActions: {
    grp: selectGroup,
    gback: showGroupPage,
    wpage: showGroupPage,
    wpn: selectWeapon,
  },
  weaponActions: {
    gtoggle: toggleGroup,
    greset: restoreGroup,
    resetall: restoreAll,
    gmax: askGroupLimit,
    mgmax: saveGroupLimit,
    wtoggle: withExistingWeapon(toggleWeapon),
    wreset: withExistingWeapon(restoreWeapon),
    wunits: withExistingWeapon(askWeaponUnits),
    mwunits: withExistingWeapon(saveWeaponUnits),
  },
};
