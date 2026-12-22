const { MessageFlags } = require('discord.js');
const editor = require('../application/template-editor-service');
const screens = require('./template-edit-screens');
const groupScreens = require('./template-group-screens');
const { checkAuthorizedAccess } = require('../../permissions/application/role-check');
const { createErrorEmbed, createInfoEmbed, createSuccessEmbed, safeReply } = require('../../../shared/discord/status-embeds');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('templates');

const context = (interaction, sessionId) => ({
  sessionId,
  userId: interaction.user.id,
  guildId: interaction.guild.id,
  guildName: interaction.guild.name,
});

const deny = (interaction) => safeReply(interaction, {
  embeds: [createErrorEmbed('Acceso denegado', 'Ya no tienes permisos para editar plantillas en este servidor.')],
  flags: MessageFlags.Ephemeral,
});

const field = (interaction, name) => interaction.fields.getTextInputValue(name);
const executeEdit = async (interaction) => {
  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  }
  if (!await checkAuthorizedAccess(interaction)) return deny(interaction);
  const sessionId = await editor.start({
    templateName: interaction.options.getString('template', true),
    userId: interaction.user.id,
    guildId: interaction.guild.id,
  });
  return screens.showOverview(interaction, sessionId);
};

const readFields = (interaction, names) => Object.fromEntries(names.map((name) => [name, field(interaction, name)]));
const parseGroupIndex = (token) => (token === 'new' ? null : Number(token));

const showOverview = ({ interaction, sessionId }) => screens.showOverview(interaction, sessionId);
const showGroup = ({ interaction, sessionId }, groupIndex) => groupScreens.showGroup(interaction, sessionId, groupIndex);

const saveBasics = (request) => {
  editor.updateBasic({ ...request.owner, ...readFields(request.interaction, ['title', 'description', 'image']) });
  return showOverview(request);
};

const saveSettings = (request) => {
  editor.updateSettings({ ...request.owner, ...readFields(request.interaction, ['color', 'url', 'reminder']) });
  return showOverview(request);
};

const updateRoles = ({ interaction, owner, sessionId }, changes) => {
  editor.updateRoles({ ...owner, guild: interaction.guild, ...changes });
  return screens.showRoles(interaction, sessionId);
};

const stageGroup = async ({ interaction, owner, sessionId }, mode, groupIndex) => {
  editor.stageGroupChange({
    ...owner,
    groupIndex,
    ...readFields(interaction, ['displayName', 'maxPlayers']),
  });
  const categories = await editor.catalogCategories();
  return groupScreens.showGroupEmojiCategories(interaction, sessionId, { mode, groupIndex, categories });
};

const showIconCategories = async ({ interaction, sessionId, args: [mode, token, page] }) => {
  const categories = await editor.catalogCategories();
  return groupScreens.showGroupEmojiCategories(interaction, sessionId, {
    mode, groupIndex: parseGroupIndex(token), categories, requestedPage: Number(page),
  });
};

const showIconWeapons = async ({ interaction, sessionId, args: [mode, token] }, category, requestedPage) => {
  const weapons = await editor.catalogWeapons(category);
  return groupScreens.showGroupEmojiWeapons(interaction, sessionId, {
    mode, groupIndex: parseGroupIndex(token), category, weapons, requestedPage,
  });
};

const askWeaponDetails = async ({ interaction, owner, sessionId }, groupIndex) => {
  const staged = await editor.stageCatalogWeapon({ ...owner, groupIndex, emojiId: interaction.values[0] });
  return groupScreens.showCatalogWeaponModal(interaction, sessionId, groupIndex, staged.result.weapon);
};

const applyGroupIcon = async (request) => {
  const { interaction, owner, args: [mode, token] } = request;
  const { result: groupIndex } = await editor.applyStagedGroupEmoji({
    ...owner, mode, groupIndex: parseGroupIndex(token), emojiId: interaction.values[0],
  });
  return mode === 'create' ? askWeaponDetails(request, groupIndex) : showGroup(request, groupIndex);
};

const deleteGroup = ({ interaction, owner, sessionId, args: [groupIndex] }) => {
  editor.deleteGroup({ ...owner, groupIndex: Number(groupIndex) });
  return screens.showWeapons(interaction, sessionId);
};

const showCatalog = async ({ interaction, sessionId, args: [groupIndex] }) => {
  const categories = await editor.catalogCategories();
  return groupScreens.showCatalogCategories(interaction, sessionId, Number(groupIndex), categories);
};

const showCatalogWeapons = async ({ interaction, sessionId, args: [groupIndex] }) => {
  const [category] = interaction.values;
  const weapons = await editor.catalogWeapons(category);
  return groupScreens.showCatalogWeapons(interaction, sessionId, Number(groupIndex), category, weapons);
};

const changeGroup = (change) => (request) => {
  const groupIndex = Number(request.args[0]);
  change({ ...request, groupIndex });
  return showGroup(request, groupIndex);
};

const addCatalogWeapon = ({ interaction, owner, groupIndex }) => editor.confirmCatalogWeapon({
  ...owner, groupIndex, ...readFields(interaction, ['units', 'url', 'label']),
});

const updateWeapon = ({ interaction, owner, groupIndex, args }) => editor.updateWeapon({
  ...owner, groupIndex, weaponIndex: Number(args[1]), ...readFields(interaction, ['name', 'units', 'emoji', 'url']),
});

const removeWeapons = ({ interaction, owner, groupIndex }) => editor.removeWeapons({
  ...owner, groupIndex, weaponIndices: interaction.values,
});

const showWeaponMenu = (mode) => ({ interaction, sessionId, args: [groupIndex, page] }) => (
  groupScreens.showWeaponMenu(interaction, sessionId, Number(groupIndex), Number(page), mode)
);

const closePanel = (interaction, embed) => screens.respondPanel(interaction, { embeds: [embed], components: [] });

const saveTemplate = async ({ interaction, owner }) => {
  if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate();
  const { created, template } = await editor.save(owner);
  return closePanel(interaction, createSuccessEmbed(
    created ? 'Plantilla creada' : 'Plantilla actualizada',
    `**${template.title}** se guardó correctamente.`,
  ));
};

const cancelEdit = ({ interaction, owner }) => {
  editor.cancel(owner);
  return closePanel(interaction, createInfoEmbed('Edición cancelada', 'No se guardó ningún cambio.'));
};

const ACTIONS = new Map(Object.entries({
  home: showOverview,
  basic: ({ interaction, sessionId }) => screens.showBasicInfo(interaction, sessionId),
  'basic-submit': saveBasics,
  settings: ({ interaction, sessionId }) => screens.showSettings(interaction, sessionId),
  'settings-submit': saveSettings,
  roles: ({ interaction, sessionId }) => screens.showRoles(interaction, sessionId),
  'roles-select': (request) => updateRoles(request, { roleIds: request.interaction.values, append: true }),
  'roles-clear': (request) => updateRoles(request, { roleIds: [] }),
  groups: ({ interaction, sessionId, args }) => screens.showWeapons(interaction, sessionId, Number(args[0])),
  group: (request) => showGroup(request, Number(request.args[0])),
  'group-select': (request) => showGroup(request, Number(request.interaction.values[0])),
  'group-new': ({ interaction, sessionId }) => groupScreens.showNewGroupModal(interaction, sessionId),
  'group-new-submit': (request) => stageGroup(request, 'create', null),
  'group-edit': ({ interaction, sessionId, args }) => (
    groupScreens.showEditGroupModal(interaction, sessionId, Number(args[0]))
  ),
  'group-edit-submit': (request) => stageGroup(request, 'edit', Number(request.args[0])),
  'group-icon-categories': showIconCategories,
  'group-icon-category': (request) => showIconWeapons(request, request.interaction.values[0]),
  'group-icon-weapons': (request) => showIconWeapons(request, request.args[2], Number(request.args[3])),
  'group-icon-select': applyGroupIcon,
  'group-delete': ({ interaction, sessionId, args }) => (
    groupScreens.showDeleteConfirmation(interaction, sessionId, Number(args[0]))
  ),
  'group-delete-ok': deleteGroup,
  catalog: showCatalog,
  'catalog-category': showCatalogWeapons,
  'catalog-add': (request) => askWeaponDetails(request, Number(request.args[0])),
  'catalog-add-submit': changeGroup(addCatalogWeapon),
  'weapon-edit-menu': showWeaponMenu('edit'),
  'weapon-remove-menu': showWeaponMenu('remove'),
  'weapon-edit-select': ({ interaction, sessionId, args }) => (
    groupScreens.showWeaponEditModal(interaction, sessionId, Number(args[0]), Number(interaction.values[0]))
  ),
  'weapon-edit-submit': changeGroup(updateWeapon),
  'weapon-remove-select': changeGroup(removeWeapons),
  save: saveTemplate,
  cancel: cancelEdit,
}));

const parseRequest = (interaction) => {
  const [, action, ...rest] = interaction.customId.split(':');
  const sessionId = rest.at(-1);
  return { action, request: { interaction, sessionId, args: rest, owner: context(interaction, sessionId) } };
};

const handleInteraction = async (interaction) => {
  if (!interaction.customId?.startsWith('te:')) return false;
  if (!await checkAuthorizedAccess(interaction)) {
    await deny(interaction);
    return true;
  }

  const { action, request } = parseRequest(interaction);
  const run = ACTIONS.get(action);
  if (!run) {
    await safeReply(interaction, { content: 'Esta opción del editor ya no está disponible.', ephemeral: true });
    return true;
  }
  try {
    await run(request);
  } catch (error) {
    logger.error(`Error en editor (${action}):`, error);
    await safeReply(interaction, {
      embeds: [createErrorEmbed('No se pudo completar la acción', error.message || 'Ocurrió un error en el editor.')],
      flags: MessageFlags.Ephemeral,
    });
  }
  return true;
};

module.exports = { executeEdit, handleInteraction };
