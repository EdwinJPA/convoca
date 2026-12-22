const {
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} = require('discord.js');
const setupService = require('../application/setup-service');
const setupUi = require('./setup-ui');
const { createErrorEmbed, createSuccessEmbed, safeReply } = require('../../../shared/discord/status-embeds');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('setup');

const isAdministrator = (interaction) => Boolean(
  interaction.guild
  && interaction.member?.permissions?.has(PermissionFlagsBits.Administrator)
);

const editPanel = async (interaction, payload) => {
  if (interaction.deferred || interaction.replied) return interaction.editReply(payload);
  if (interaction.isMessageComponent?.()) return interaction.update(payload);
  return interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
};

const dashboard = async (interaction) => {
  const status = await setupService.getSetupStatus(interaction.guild, interaction.channelId);
  return editPanel(interaction, setupUi.buildDashboard({
    status,
    userId: interaction.user.id,
    guildId: interaction.guild.id,
    sourceChannelId: interaction.channelId,
  }));
};

const loadStatus = (interaction) => setupService.getSetupStatus(interaction.guild, interaction.channelId);

const panelTarget = ({ channelId, guild, user }) => ({
  userId: user.id,
  guildId: guild.id,
  sourceChannelId: channelId,
});

const showStatusScreen = (build) => async (interaction) => {
  const status = await loadStatus(interaction);
  return editPanel(interaction, build({ status, ...panelTarget(interaction) }));
};

const showConfirmation = (build) => (interaction) => editPanel(interaction, build(panelTarget(interaction)));

const showEconomy = showStatusScreen(setupUi.buildEconomyScreen);

const saveThen = (save, show) => async (interaction) => {
  await save(interaction);
  return show(interaction);
};

const saveRoles = ({ guild, user, values }) => (
  setupService.saveAuthorizedRoles({ guild, roleIds: values, userId: user.id })
);
const saveEconomyRoles = ({ guild, user, values }) => (
  setupService.saveEconomyRoles({ guild, roleIds: values, userId: user.id })
);
const clearEconomyRoles = ({ guild, user }) => (
  setupService.saveEconomyRoles({ guild, roleIds: [], userId: user.id })
);
const saveEconomyChannel = ({ channelId, guild, user, values }) => (
  setupService.saveEconomyChannel({ guild, sourceChannelId: channelId, channelId: values[0], userId: user.id })
);
const clearEconomyChannel = ({ channelId, guild }) => setupService.clearLogChannel(guild.id, channelId);
const saveVoiceGenerators = ({ guild, user, values }) => (
  setupService.setTemporaryVoiceGenerators({ guild, channelIds: values, updatedBy: user.id })
);
const clearVoiceGenerators = ({ guild }) => setupService.clearTemporaryVoiceGenerators(guild.id);

const showPermissions = (interaction) => {
  const permissions = interaction.channel?.permissionsFor?.(interaction.guild.members.me);
  return editPanel(interaction, setupUi.buildPermissionScreen({ permissions, ...panelTarget(interaction) }));
};

const finish = async (interaction) => {
  const status = await loadStatus(interaction);
  if (!status.baseReady) return dashboard(interaction);
  return editPanel(interaction, {
    embeds: [createSuccessEmbed(
      'Configuración completada',
      'El bot ya está listo para crear plantillas y raids. Puedes volver a ejecutar `/setup` en cualquier momento para cambiar estos valores.',
    )],
    components: [],
  });
};

const ACTIONS = {
  home: { run: dashboard },
  roles: { run: showStatusScreen(setupUi.buildRolesScreen) },
  'roles-save': { run: saveThen(saveRoles, dashboard), accepts: 'isRoleSelectMenu' },
  economy: { run: showEconomy },
  'economy-roles-save': { run: saveThen(saveEconomyRoles, showEconomy), accepts: 'isRoleSelectMenu' },
  'economy-channel-save': { run: saveThen(saveEconomyChannel, showEconomy), accepts: 'isChannelSelectMenu' },
  'economy-clear': { run: showConfirmation(setupUi.buildEconomyClearConfirmation), accepts: 'isButton' },
  'economy-clear-confirm': { run: saveThen(clearEconomyChannel, dashboard), accepts: 'isButton' },
  'economy-roles-clear': { run: showConfirmation(setupUi.buildEconomyRolesClearConfirmation), accepts: 'isButton' },
  'economy-roles-clear-confirm': { run: saveThen(clearEconomyRoles, dashboard), accepts: 'isButton' },
  voice: { run: showStatusScreen(setupUi.buildTemporaryVoiceScreen) },
  'voice-save': { run: saveThen(saveVoiceGenerators, dashboard), accepts: 'isChannelSelectMenu' },
  'voice-clear': { run: saveThen(clearVoiceGenerators, dashboard), accepts: 'isButton' },
  check: { run: showPermissions },
  finish: { run: finish },
};

const findAction = (name, interaction) => {
  const action = Object.hasOwn(ACTIONS, name) ? ACTIONS[name] : null;
  return action && (!action.accepts || interaction[action.accepts]?.()) ? action.run : null;
};

const replyError = (interaction, title, description) => safeReply(interaction, {
  embeds: [createErrorEmbed(title, description)],
  flags: MessageFlags.Ephemeral,
});

const execute = async (interaction) => {
  if (!isAdministrator(interaction)) {
    return replyError(interaction, 'Acceso denegado', 'Solo los administradores pueden configurar el bot.');
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  return dashboard(interaction);
};

const handleInteraction = async (interaction) => {
  const route = setupUi.parseComponentId(interaction.customId);
  if (!route) return false;

  const isOwner = route.userId === interaction.user.id && route.guildId === interaction.guild.id;
  if (!isOwner || !isAdministrator(interaction)) {
    await replyError(interaction, 'Panel protegido', 'Solo el administrador que abrió este asistente puede utilizarlo.');
    return true;
  }

  const run = findAction(route.action, interaction);
  if (!run) {
    await replyError(interaction, 'Opción inválida', 'Esta opción del asistente ya no está disponible. Ejecuta `/setup` de nuevo.');
    return true;
  }
  try {
    await run(interaction);
  } catch (error) {
    logger.error('setup interactivo:', error);
    await replyError(interaction, 'No se pudo guardar', error.message || 'Ocurrió un error durante la configuración.');
  }
  return true;
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setup')
    .setDescription('Abre el asistente de configuración inicial del servidor')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  execute,
  handleInteraction,
};
