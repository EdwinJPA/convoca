const { MessageFlags, PermissionFlagsBits } = require('discord.js');
const albionApi = require('../infrastructure/albion-api');
const registration = require('../application/registration-service');
const { cid, parseId } = require('./registration-setup-ids');
const { modal, render, safeName } = require('./registration-setup-panels');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('registration');

const { RegistrationError } = registration;

const CANDIDATE_TTL_MS = 10 * 60_000;
const UNKNOWN_INTERACTION = 10062;
const EXPIRED_TOKEN = 10015;
const INVALID_FORM = 50035;
const MISSING_PERMISSIONS = 50013;
const AUDIT_PERMISSIONS = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
];

const pending = new Map();
const searches = new Map();

const isAdmin = ({ member }) => Boolean(member?.permissions?.has(PermissionFlagsBits.Administrator));
const pendingKey = ({ guildId, user, message }) => `${guildId}:${user.id}:${message?.id || ''}`;
const isGone = (error) => error?.code === UNKNOWN_INTERACTION || error?.code === EXPIRED_TOKEN;
const isExpectedError = (error) => error instanceof RegistrationError || error instanceof albionApi.AlbionApiError;
const readField = (interaction, name) => interaction.fields.getTextInputValue(name).trim();

const logStep = (interaction, stage, details = {}) => logger.info('/setup-registro:', {
  action: parseId(interaction.customId)?.action,
  stage,
  guildId: interaction.guildId,
  userId: interaction.user.id,
  messageId: interaction.message?.id,
  ...details,
});

const load = async ({ guild, guildId, user }) => ({
  config: await registration.getConfig(guildId),
  rules: await registration.getRules(guildId),
  guild,
  userId: user.id,
});

const describeFailure = (error, { openingModal, savedGuild }) => {
  if (savedGuild) return 'El gremio se guardó, pero no se pudo actualizar el panel. Pulsa Volver para ver la configuración actual.';
  if (error?.code === MISSING_PERMISSIONS) return 'Discord no permitió el cambio. Revisa los permisos y la jerarquía del bot.';
  if (error?.code === INVALID_FORM) {
    return openingModal
      ? 'Discord rechazó el formulario de registro. Abre `/setup-registro` de nuevo; si persiste, revisa el registro de errores del bot.'
      : 'Discord rechazó la actualización del panel. Abre `/setup-registro` de nuevo.';
  }
  if (isExpectedError(error)) return error.message;
  return openingModal
    ? 'No se pudo abrir el formulario de registro. Abre `/setup-registro` de nuevo e inténtalo otra vez.'
    : 'No se pudo guardar el cambio. Revisa la API de Albion y los permisos.';
};

const showErrorInPanel = async (interaction, errorMessage, { panelState, candidate, savedGuild }) => {
  try {
    await interaction.editReply(render({
      ...panelState,
      screen: candidate ? 'pending' : 'error',
      candidate,
      errorMessage,
      savedGuild,
    }));
    return true;
  } catch (error) {
    logger.warn('/setup-registro: no se pudo mostrar el error en el panel', {
      code: error?.code,
      name: error?.name,
    });
    return isGone(error);
  }
};

const respondError = async (interaction, error, options = {}) => {
  logger.warn('/setup-registro:', {
    action: parseId(interaction.customId)?.action,
    code: error?.code,
    name: error?.name,
    message: isExpectedError(error) ? error.message.slice(0, 300) : undefined,
  });
  if (isGone(error)) return;
  const message = describeFailure(error, options);
  const isAcknowledged = interaction.deferred || interaction.replied;
  if (options.panelState && isAcknowledged && await showErrorInPanel(interaction, message, options)) return;
  const payload = { content: `❌ ${message}`, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } };
  await (isAcknowledged ? interaction.followUp(payload) : interaction.reply(payload));
};

const FORMS = {
  add: {
    submit: 'add-submit',
    title: 'Añadir gremio',
    fields: [
      { id: 'name', label: 'Nombre exacto del gremio' },
      { id: 'tag', label: 'Etiqueta para el apodo', max: 12 },
    ],
  },
  tag: {
    submit: 'tag-submit',
    title: 'Editar etiqueta',
    fields: [{ id: 'tag', label: 'Nueva etiqueta para el apodo', max: 12 }],
  },
  unlink: {
    submit: 'unlink-submit',
    title: 'Desvincular usuario',
    fields: [{ id: 'user-id', label: 'ID del usuario de Discord', min: 15, max: 22 }],
  },
};

const clearProgress = (key) => {
  pending.delete(key);
  searches.delete(key);
};

const openForm = async (interaction, { action, userId, guildId, entityId }) => {
  const { submit, title, fields } = FORMS[action];
  if (action === 'add') clearProgress(pendingKey(interaction));
  try {
    await interaction.showModal(modal(cid(submit, userId, guildId, action === 'tag' ? entityId : ''), title, fields));
  } catch (error) {
    await respondError(interaction, error, { openingModal: true });
  }
};

const requireRule = (rule) => {
  if (!rule) throw new RegistrationError('Gremio no encontrado. Actualiza el panel.');
  return rule;
};

const assertNotConfigured = (rules, entityId) => {
  if (rules.some((rule) => rule.entityId === entityId)) {
    throw new RegistrationError('Ese gremio ya está configurado. Selecciónalo en el panel para editarlo.');
  }
};

const updateRule = ({ state, rule }, changes) => {
  const [primaryRoleId, ...additionalRoleIds] = registration.ruleRoles(requireRule(rule));
  return registration.saveGuildRule({
    guild: state.guild,
    entity: { id: rule.entityId, name: rule.entityName },
    tag: registration.ruleTag(rule),
    primaryRoleId,
    additionalRoleIds,
    createdBy: state.userId,
    ...changes,
  });
};

const setRegion = async ({ interaction, state }) => {
  await registration.configure({
    guildId: state.guild.id,
    region: interaction.values[0],
    auditChannelId: state.config?.auditChannelId || null,
    updatedBy: state.userId,
  });
};

const setAuditChannel = async ({ interaction, state }) => {
  const { config, guild, userId } = state;
  if (!config?.region) throw new RegistrationError('Selecciona primero el servidor de Albion.');
  const [channelId] = interaction.values;
  const channel = guild.channels.cache.get(channelId) || await guild.channels.fetch(channelId);
  if (!channel?.send || !channel.permissionsFor(guild.members.me)?.has(AUDIT_PERMISSIONS)) {
    throw new RegistrationError('El bot necesita ver, escribir y enviar embeds en el canal de auditoría.');
  }
  await registration.configure({
    guildId: guild.id,
    region: config.region,
    auditChannelId: channel.id,
    updatedBy: userId,
  });
};

const toggleKick = ({ state }) => registration.setKickOnDeparture({
  guildId: state.guild.id,
  enabled: !state.config?.kickOnDeparture,
  updatedBy: state.userId,
});

const readGuildForm = (interaction, { config, rules }) => {
  if (!config?.enabled || !config.region) throw new RegistrationError('Selecciona primero el servidor de Albion.');
  if (rules.length >= registration.MAX_RULES) {
    throw new RegistrationError(`Este servidor alcanzó el límite de ${registration.MAX_RULES} gremios.`);
  }
  const tag = readField(interaction, 'tag').toUpperCase();
  if (!/^[A-Z0-9]{1,12}$/.test(tag)) {
    throw new RegistrationError('La etiqueta debe tener entre 1 y 12 letras o números.');
  }
  return { name: readField(interaction, 'name'), tag, region: config.region };
};

const storeCandidate = (key, candidate) => {
  for (const [storedKey, { expiresAt }] of pending) {
    if (expiresAt < Date.now()) pending.delete(storedKey);
  }
  pending.set(key, candidate);
};

const searchGuild = async ({ interaction, state, key, startedAt, isCurrentSearch }) => {
  const { name, tag, region } = readGuildForm(interaction, state);
  logStep(interaction, 'search-start', { region });
  const entity = await albionApi.findGuildByName(region, name);
  if (!isCurrentSearch()) return { handled: true };
  logStep(interaction, 'search-success', { region, entityId: entity.id, elapsedMs: Date.now() - startedAt });
  assertNotConfigured(state.rules, entity.id);
  const candidate = { entity, tag, region, expiresAt: Date.now() + CANDIDATE_TTL_MS };
  storeCandidate(key, candidate);
  await interaction.editReply(render({ ...state, screen: 'pending', candidate }));
  return { handled: true };
};

const requireCandidate = (key, { config, rules }) => {
  const candidate = pending.get(key);
  if (!candidate || candidate.expiresAt < Date.now()) {
    throw new RegistrationError('La selección expiró. Pulsa Añadir gremio de nuevo.');
  }
  if (candidate.region !== config?.region) {
    throw new RegistrationError('Cambió el servidor de Albion. Pulsa Añadir gremio y busca el gremio de nuevo.');
  }
  assertNotConfigured(rules, candidate.entity.id);
  return candidate;
};

const readGuildRoles = ({ values }) => {
  const isValid = Array.isArray(values)
    && values.length >= 1
    && values.length <= 25
    && new Set(values).size === values.length;
  if (!isValid) throw new RegistrationError('Selecciona entre 1 y 25 roles distintos para guardar el gremio.');
  return values;
};

const saveCandidate = async (context) => {
  const { interaction, state, key, startedAt, progress } = context;
  const { entity, tag } = requireCandidate(key, state);
  const roleIds = readGuildRoles(interaction);
  const [primaryRoleId, ...additionalRoleIds] = roleIds;
  logStep(interaction, 'role-selected', { entityId: entity.id, roleId: primaryRoleId, roleCount: roleIds.length });
  await registration.saveGuildRule({
    guild: state.guild, entity, tag, primaryRoleId, additionalRoleIds, createdBy: state.userId,
  });
  pending.delete(key);
  progress.savedGuild = true;
  logStep(interaction, 'guild-saved', {
    entityId: entity.id, roleCount: roleIds.length, elapsedMs: Date.now() - startedAt,
  });
  const additional = additionalRoleIds.length > 0
    ? ` Roles adicionales: ${additionalRoleIds.map((id) => `<@&${id}>`).join(', ')}.`
    : '';
  return { notice: `✅ Gremio **${safeName(entity.name)}** guardado con el rol principal <@&${primaryRoleId}>.${additional}` };
};

const showRule = async ({ interaction, state }) => {
  await interaction.editReply(render({ ...state, screen: 'detail', entityId: interaction.values[0] }));
  return { handled: true };
};

const setPrimaryRole = async (context) => {
  const [primaryRoleId] = context.interaction.values;
  const additionalRoleIds = registration.ruleRoles(requireRule(context.rule))
    .slice(1)
    .filter((roleId) => roleId !== primaryRoleId);
  await updateRule(context, { primaryRoleId, additionalRoleIds });
};

const setAdditionalRoles = async (context) => {
  const [primaryRoleId] = registration.ruleRoles(requireRule(context.rule));
  await updateRule(context, {
    additionalRoleIds: context.interaction.values.filter((roleId) => roleId !== primaryRoleId),
  });
};

const setTag = async (context) => {
  requireRule(context.rule);
  await updateRule(context, { tag: context.interaction.fields.getTextInputValue('tag') });
};

const clearAdditionalRoles = async (context) => {
  await updateRule(context, { additionalRoleIds: [] });
};

const removeRule = async ({ state, rule }) => {
  const { entityId, entityName } = requireRule(rule);
  await registration.removeGuildRule({ guildId: state.guild.id, entityId });
  return { notice: `✅ Gremio **${safeName(entityName)}** eliminado.` };
};

const unlinkMember = async ({ interaction, state }) => {
  const userId = readField(interaction, 'user-id');
  if (!/^\d{15,22}$/.test(userId)) throw new RegistrationError('Escribe un ID válido de Discord.');
  if (!await registration.removeRegistration(state.guild, userId)) {
    throw new RegistrationError('El usuario no tiene un personaje vinculado.');
  }
  return { notice: `✅ Se desvinculó el personaje de <@${userId}>.` };
};

const refresh = async () => {};

const ACTIONS = {
  home: { run: refresh },
  detail: { run: refresh, nextScreen: 'detail' },
  remove: { run: refresh, nextScreen: 'confirm' },
  region: { run: setRegion, accepts: 'isStringSelectMenu' },
  audit: { run: setAuditChannel, accepts: 'isChannelSelectMenu' },
  'add-submit': { run: searchGuild, accepts: 'isModalSubmit' },
  'create-role': { run: saveCandidate, accepts: 'isRoleSelectMenu' },
  'toggle-kick': { run: async (context) => { await toggleKick(context); }, accepts: 'isButton' },
  select: { run: showRule, accepts: 'isStringSelectMenu' },
  primary: { run: setPrimaryRole, accepts: 'isRoleSelectMenu', nextScreen: 'detail' },
  additional: { run: setAdditionalRoles, accepts: 'isRoleSelectMenu', nextScreen: 'detail' },
  'tag-submit': { run: setTag, accepts: 'isModalSubmit', nextScreen: 'detail' },
  'clear-extra': { run: clearAdditionalRoles, nextScreen: 'detail' },
  'remove-confirm': { run: removeRule },
  'unlink-submit': { run: unlinkMember, accepts: 'isModalSubmit' },
};

const findAction = (name, interaction) => {
  const action = Object.hasOwn(ACTIONS, name) ? ACTIONS[name] : null;
  if (!action || (action.accepts && !interaction[action.accepts]?.())) {
    throw new RegistrationError('Acción desconocida. Abre `/setup-registro` de nuevo.');
  }
  return action;
};

const reportActionError = async (error, { interaction, action, key, state, progress }) => {
  if (action !== 'add-submit' && action !== 'create-role') {
    await respondError(interaction, error);
    return;
  }
  const candidate = action === 'create-role' ? pending.get(key) : null;
  const isReusable = Boolean(candidate)
    && candidate.expiresAt >= Date.now()
    && candidate.region === state?.config?.region;
  if (!isReusable) pending.delete(key);
  await respondError(interaction, error, {
    panelState: state || { config: null, rules: [], guild: interaction.guild, userId: interaction.user.id },
    candidate: isReusable ? candidate : null,
    savedGuild: progress.savedGuild,
  });
};

const trackSearch = (key, isGuildSearch) => {
  if (!isGuildSearch) return { isCurrentSearch: () => true, finishSearch: () => {} };
  const token = {};
  searches.set(key, token);
  const isCurrentSearch = () => searches.get(key) === token;
  return { isCurrentSearch, finishSearch: () => { if (isCurrentSearch()) searches.delete(key); } };
};

const showSearch = async (interaction) => {
  logStep(interaction, 'submit-received');
  await interaction.editReply(render({
    config: null,
    rules: [],
    guild: interaction.guild,
    userId: interaction.user.id,
    screen: 'search',
    query: { name: readField(interaction, 'name') },
  }));
};

const runAction = async (interaction, { action, entityId }) => {
  const key = pendingKey(interaction);
  const isGuildSearch = action === 'add-submit' && Boolean(interaction.isModalSubmit?.());
  if (action === 'home' || isGuildSearch) clearProgress(key);
  const { isCurrentSearch, finishSearch } = trackSearch(key, isGuildSearch);
  const progress = { savedGuild: false };
  const startedAt = Date.now();
  let state;
  try {
    await interaction.deferUpdate();
    if (isGuildSearch) await showSearch(interaction);
    state = await load(interaction);
    if (!isCurrentSearch()) return;
    const { run, nextScreen = 'home' } = findAction(action, interaction);
    const rule = state.rules.find((item) => item.entityId === entityId);
    const result = await run({ interaction, state, rule, key, startedAt, isCurrentSearch, progress });
    if (result?.handled) return;
    const updated = await load(interaction);
    await interaction.editReply(render({ ...updated, screen: nextScreen, entityId, notice: result?.notice }));
  } catch (error) {
    if (isCurrentSearch()) await reportActionError(error, { interaction, action, key, state, progress });
  } finally {
    finishSearch();
  }
};

const handleInteraction = async (interaction) => {
  const target = parseId(interaction.customId);
  if (!target) return false;
  if (interaction.guildId !== target.guildId || interaction.user.id !== target.userId || !isAdmin(interaction)) {
    await interaction.reply({
      content: 'Este panel pertenece a otro administrador o servidor.',
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }
  if (Object.hasOwn(FORMS, target.action) && interaction.isButton?.()) await openForm(interaction, target);
  else await runAction(interaction, target);
  return true;
};

module.exports = { handleInteraction, isAdmin, load };
