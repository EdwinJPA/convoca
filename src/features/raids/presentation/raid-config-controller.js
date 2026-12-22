const { MessageFlags } = require('discord.js');
const { isUserError } = require('../../../shared/user-error');
const { pendingRaids } = require('../application/raid-draft-store');
const { draftActions } = require('./raid-config-draft-actions');
const { parseId } = require('./raid-config-ids');
const { navigationActions, weaponActions } = require('./raid-config-weapon-actions');
const { overviewFor } = require('./raid-draft-panels');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('raids');

const ACTIONS = new Map(Object.entries({ ...draftActions, ...navigationActions, ...weaponActions }));
const EXPIRED_PANEL = {
  content: '⏰ Esta sesión ha expirado (15 min). Ejecuta el comando de creación o edición nuevamente.',
  embeds: [],
  components: [],
};

const ignoreFailure = async (action) => {
  try {
    await action();
  } catch { }
};

const replyPrivately = (interaction, content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

const reportExpired = (interaction) => ignoreFailure(() => (
  interaction.isModalSubmit() && !interaction.isFromMessage?.()
    ? interaction.reply({ ...EXPIRED_PANEL, flags: MessageFlags.Ephemeral })
    : interaction.update(EXPIRED_PANEL)
));

const reportFailure = async (interaction, error) => {
  if (isUserError(error)) {
    await replyPrivately(interaction, `⚠️ ${error.message}`);
    return;
  }
  logger.error('handleWeaponConfigInteraction:', error);
  if (interaction.replied || interaction.deferred) return;
  await replyPrivately(interaction, 'No se pudo aplicar el cambio de configuración. Inténtalo de nuevo.');
};

const refersToMissingGroup = ({ action, groupKey }, draft) => Boolean(groupKey)
  && action !== 'resetall'
  && !Object.hasOwn(draftActions, action)
  && !draft.template.weapons?.[groupKey];

const isLockedChange = ({ action }, draft) => Boolean(draft.weaponsLocked) && Object.hasOwn(weaponActions, action);

async function handleWeaponConfigInteraction(interaction) {
  const target = parseId(interaction.customId);
  if (!target) return;

  const { pendingId: draftId, action, groupKey, weaponIndex } = target;
  const draft = pendingRaids.get(draftId);
  if (!draft) {
    await reportExpired(interaction);
    return;
  }
  if (draft.user?.id && interaction.user.id !== draft.user.id) {
    await ignoreFailure(() => replyPrivately(interaction, 'Solo quien inició esta creación o edición puede configurar el raid.'));
    return;
  }

  const handle = ACTIONS.get(action);
  if (!handle || refersToMissingGroup(target, draft)) {
    await ignoreFailure(() => interaction.update(overviewFor(draft, draftId)));
    return;
  }
  if (isLockedChange(target, draft)) {
    await replyPrivately(interaction, '🔒 Este raid ya tiene inscripciones; sus armas y cupos no se pueden cambiar.');
    return;
  }

  try {
    await handle({ interaction, draft, draftId, groupKey, weaponIndex });
  } catch (error) {
    await ignoreFailure(() => reportFailure(interaction, error));
  }
}

module.exports = { handleWeaponConfigInteraction };
