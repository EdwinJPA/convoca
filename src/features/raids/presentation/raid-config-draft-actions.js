const { isValidHex } = require('../../../shared/hex-color');
const { parseUTCTime } = require('../../../shared/time');
const { UserError } = require('../../../shared/user-error');
const { pendingRaids } = require('../application/raid-draft-store');
const {
  isHttpUrl,
  parseYesNo,
  shouldNotifyRolesByDefault,
  validateReminder,
} = require('../domain/raid-input');
const { buildRaidBasicsModal, buildRaidSettingsModal } = require('./raid-config-modals');
const { overviewFor } = require('./raid-draft-panels');

const MAX_LOOTERS = 100;

const showOverview = ({ interaction, draft, draftId, groupKey }) => (
  interaction.update(overviewFor(draft, draftId, groupKey ?? undefined))
);

const showUpdatedOverview = ({ interaction, draft, draftId }) => interaction.update(overviewFor(draft, draftId));

const readField = (interaction, name) => interaction.fields.getTextInputValue(name).trim();

const readUserInput = (read) => {
  try {
    return read();
  } catch (error) {
    throw new UserError(error.message);
  }
};

const readSelectedRoles = ({ guild, values }, everyoneMessage) => {
  const roleIds = [...new Set(values || [])];
  if (roleIds.includes(guild.id)) throw new UserError(everyoneMessage);
  if (roleIds.some((roleId) => !guild.roles.cache.has(roleId))) {
    throw new UserError('Uno de los roles seleccionados ya no existe. Abre la lista de nuevo.');
  }
  return roleIds;
};

const addNotificationRoles = (context) => {
  const { interaction, draft } = context;
  const selected = readSelectedRoles(interaction, '`@everyone` no está permitido.');
  draft.finalNotificationRoles = [...new Set([...(draft.finalNotificationRoles || []), ...selected])];
  draft.shouldSendMassDm = shouldNotifyRolesByDefault(draft.finalNotificationRoles);
  return showUpdatedOverview(context);
};

const setJoinRoles = (context) => {
  const { interaction, draft } = context;
  draft.finalJoinRoles = readSelectedRoles(
    interaction,
    '`@everyone` no puede usarse para restringir las inscripciones.',
  );
  return showUpdatedOverview(context);
};

const cancelDraft = ({ interaction, draftId }) => {
  pendingRaids.delete(draftId);
  return interaction.update({ content: 'Creación/edición cancelada.', embeds: [], components: [] });
};

const currentReminder = ({ finalReminder, eventTimestamp }) => ({ reminder: finalReminder, eventTimestamp });

const saveBasics = (context) => {
  const { interaction, draft } = context;
  const time = readField(interaction, 'time');
  const description = readField(interaction, 'description');
  const color = readField(interaction, 'color');
  const image = readField(interaction, 'image');
  const eventTimestamp = readUserInput(() => {
    const timestamp = parseUTCTime(time);
    validateReminder(draft.finalReminder, timestamp, currentReminder(draft));
    return timestamp;
  });
  if (color && !isValidHex(color)) throw new UserError('Color inválido. Usa `#FFFFFF`.');
  if (!isHttpUrl(image)) throw new UserError('La imagen debe usar una URL http o https válida.');

  Object.assign(draft, {
    title: readField(interaction, 'title') || null,
    time,
    eventTimestamp,
    description: draft.mode === 'edit' ? description : description || null,
    color: color || null,
    image: image || null,
  });
  return showUpdatedOverview(context);
};

const readLooters = (interaction, draft) => {
  const input = readField(interaction, 'looters');
  const looters = Number(input);
  if (!/^\d+$/.test(input) || looters > MAX_LOOTERS) {
    throw new UserError(`Looters debe ser un entero entre 0 y ${MAX_LOOTERS}.`);
  }
  if (draft.mode === 'edit' && looters < (draft.currentLooterCount || 0)) {
    throw new UserError(`Hay ${draft.currentLooterCount} looters inscritos; el máximo no puede ser menor.`);
  }
  return looters;
};

const saveSettings = (context) => {
  const { interaction, draft } = context;
  const reminder = readField(interaction, 'reminder');
  const threadEnabled = parseYesNo(readField(interaction, 'thread'));
  const shouldSendMassDm = parseYesNo(readField(interaction, 'mass_dm'));
  if (threadEnabled === null || shouldSendMassDm === null) {
    throw new UserError('Responde “sí” o “no” en las opciones de hilo y DM.');
  }
  const looters = readLooters(interaction, draft);
  const finalReminder = reminder && reminder !== '0'
    ? readUserInput(() => validateReminder(reminder, draft.eventTimestamp, currentReminder(draft)))
    : null;

  Object.assign(draft, { finalReminder, looters, threadEnabled, shouldSendMassDm });
  return showUpdatedOverview(context);
};

module.exports = {
  draftActions: {
    home: showOverview,
    gpage: showOverview,
    roles: addNotificationRoles,
    joinroles: setJoinRoles,
    basic: ({ interaction, draft, draftId }) => interaction.showModal(buildRaidBasicsModal(draftId, draft)),
    settings: ({ interaction, draft, draftId }) => interaction.showModal(buildRaidSettingsModal(draftId, draft)),
    mbasic: saveBasics,
    msettings: saveSettings,
    cancel: cancelDraft,
  },
};
