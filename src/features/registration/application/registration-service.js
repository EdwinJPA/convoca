const {
  EmbedBuilder, PermissionFlagsBits, escapeMarkdown,
} = require('discord.js');
const AlbionRegistrationConfig = require('../infrastructure/registration-config.model');
const AlbionMembershipRule = require('../infrastructure/membership-rule.model');
const AlbionRegistration = require('../infrastructure/registration.model');
const albionApi = require('../infrastructure/albion-api');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('registration');

const DEFAULT_INTERVAL_MINUTES = 360;
const MISMATCH_RECHECK_MINUTES = 12 * 60;
const MISMATCH_GRACE_MINUTES = 72 * 60;
const MIN_MISMATCH_CONFIRMATIONS = 3;
const UNKNOWN_MEMBER = 10007;
const MAX_RULES = 25;
const runningUsers = new Set();
let sweepRunning = null;
let dailySweepsQueued = 0;

class RegistrationError extends Error {
  constructor(message, code = 'registration_error') {
    super(message);
    this.name = 'RegistrationError';
    this.code = code;
  }
}

const clean = (text) => escapeMarkdown(String(text || '').replace(/\s+/g, ' ')).slice(0, 100);
const lockKey = (guildId, userId) => `${guildId}:${userId}`;
const nextCheckAt = (minutes) => new Date(Date.now() + minutes * 60_000);

const getConfig = (guildId) => AlbionRegistrationConfig.findOne({ guildId });
const getRules = (guildId) => AlbionMembershipRule.find({ guildId, entityType: 'guild' }).sort({ entityName: 1 });
const getRegistration = (guildId, discordUserId) => AlbionRegistration.findOne({ guildId, discordUserId });

const setKickOnDeparture = async ({ guildId, enabled, updatedBy }) => {
  const config = await AlbionRegistrationConfig.findOneAndUpdate(
    { guildId },
    { $set: { kickOnDeparture: enabled, updatedBy, updatedAt: new Date() } },
    { returnDocument: 'after', runValidators: true },
  );
  if (!config) throw new RegistrationError('Selecciona primero el servidor de Albion.');
  return config;
};

const configure = async ({ guildId, region, auditChannelId, updatedBy }) => {
  if (!Object.hasOwn(albionApi.REGION_BASE_URLS, region)) {
    throw new RegistrationError('Selecciona Americas, Europe o Asia.');
  }
  const previous = await getConfig(guildId);
  const registeredCount = await AlbionRegistration.countDocuments({ guildId });
  const ruleCount = await AlbionMembershipRule.countDocuments({ guildId, entityType: 'guild' });
  if (previous && previous.region !== region && (registeredCount > 0 || ruleCount > 0)) {
    throw new RegistrationError('Hay reglas o personajes vinculados en esta región. Elimínalos antes de cambiarla.');
  }
  return AlbionRegistrationConfig.findOneAndUpdate(
    { guildId },
    { $set: { region, approvalMode: 'automatic', auditChannelId, updatedBy, updatedAt: new Date(), enabled: true } },
    { upsert: true, returnDocument: 'after', runValidators: true },
  );
};

const validateRoles = (guild, roleIds) => {
  const ids = [...new Set(roleIds || [])];
  if (ids.length < 1 || ids.length > 25) throw new RegistrationError('Selecciona entre 1 y 25 roles.');
  const bot = guild.members.me;
  if (!bot?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
    throw new RegistrationError('El bot necesita el permiso Gestionar roles.');
  }
  for (const id of ids) {
    const role = guild.roles.cache.get(id);
    if (!role || role.id === guild.id || role.managed || !bot.roles.highest || role.position >= bot.roles.highest.position) {
      throw new RegistrationError('Selecciona roles existentes, editables y por debajo del rol más alto del bot.');
    }
  }
  return ids;
};

const ruleRoles = (rule) => [...new Set(rule.primaryRoleId
  ? [rule.primaryRoleId, ...(rule.additionalRoleIds || [])]
  : (rule.roleIds || []))];
const ruleTag = (rule) => String(rule.entityTag || rule.entityName || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 12).toUpperCase();

const saveGuildRule = async ({ guild, entity, tag, primaryRoleId, additionalRoleIds = [], createdBy }) => {
  const config = await getConfig(guild.id);
  if (!config?.enabled) throw new RegistrationError('Selecciona la región en `/setup-registro`.');
  const normalizedTag = String(tag || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{1,12}$/.test(normalizedTag)) throw new RegistrationError('La etiqueta debe tener entre 1 y 12 letras o números.');
  const ids = validateRoles(guild, [primaryRoleId, ...additionalRoleIds]);
  const existing = await AlbionMembershipRule.findOne({ guildId: guild.id, entityType: 'guild', entityId: entity.id });
  if (!existing && await AlbionMembershipRule.countDocuments({ guildId: guild.id, entityType: 'guild' }) >= MAX_RULES) {
    throw new RegistrationError(`Este servidor alcanzó el límite de ${MAX_RULES} reglas.`);
  }
  const rule = await AlbionMembershipRule.findOneAndUpdate(
    { guildId: guild.id, entityType: 'guild', entityId: entity.id },
    {
      $set: {
        entityName: entity.name,
        entityTag: normalizedTag,
        primaryRoleId,
        additionalRoleIds: ids.filter((id) => id !== primaryRoleId),
        roleIds: ids,
        updatedAt: new Date(),
      },
      $setOnInsert: { createdBy, createdAt: new Date() },
    },
    { upsert: true, returnDocument: 'after', runValidators: true },
  );
  await AlbionRegistration.updateMany({ guildId: guild.id }, { $set: { nextCheckAt: new Date() } });
  return rule;
};

const matchingRule = (player, rules) => rules.find((rule) => rule.entityType === 'guild' && player.guildId && rule.entityId === player.guildId);
const matchingRoleIds = (player, rules) => new Set(ruleRoles(matchingRule(player, rules) || {}));
const registeredGuildId = (registration) => registration.registeredGuildId
  || registration.departureGuildId || registration.lastGuildId || null;
const clearDeparture = (registration) => {
  registration.consecutiveMismatches = 0;
  registration.mismatchStartedAt = null;
  registration.mismatchGuildId = null;
  registration.departureConfirmedAt = null;
  registration.departureGuildId = null;
};

const preserveRegisteredGuild = async (registration) => {
  const originalGuildId = registeredGuildId(registration);
  if (!originalGuildId) {
    throw new RegistrationError('No se puede determinar el gremio original de tu registro. Pide a un administrador que lo desvincule y vuelve a registrarte.', 'registration_origin_missing');
  }
  if (!registration.registeredGuildId && originalGuildId) {
    registration.registeredGuildId = originalGuildId;
    await registration.save();
  }
  return originalGuildId;
};

const removeGuildRule = async ({ guildId, entityId }) => {
  const result = await AlbionMembershipRule.deleteOne({ guildId, entityType: 'guild', entityId });
  if (result.deletedCount) await AlbionRegistration.updateMany({ guildId }, { $set: { nextCheckAt: new Date() } });
  return Boolean(result.deletedCount);
};

const sendAudit = async (guild, config, title, fields) => {
  if (!config?.auditChannelId) return false;
  try {
    const channel = await guild.channels.fetch(config.auditChannelId);
    if (!channel?.send) return false;
    const embed = new EmbedBuilder().setTitle(title).setColor(0x5865f2).addFields(fields).setTimestamp();
    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
    return true;
  } catch (error) {
    logger.warn(`No se pudo publicar auditoría Albion en ${guild.id}:`, error?.message);
    return false;
  }
};

const syncNickname = async (member, registration, player, rule) => {
  const bot = member.guild.members.me;
  if (!bot?.permissions?.has(PermissionFlagsBits.ManageNicknames) || !member.manageable) return false;
  const expected = rule ? `[${ruleTag(rule)}] ${player.name}`.slice(0, 32) : registration.originalNickname;
  if (!rule && member.nickname !== registration.managedNickname) return false;
  if (rule && !registration.managedNickname) registration.originalNickname = member.nickname || null;
  if (member.nickname !== expected) await member.setNickname(expected, rule ? 'Registro de gremio Albion' : 'Salida del gremio Albion');
  registration.managedNickname = rule ? expected : null;
  return true;
};

const reconcileRoles = async ({ member, registration, desired, rules, removeAllManagedRoles = false }) => {
  const bot = member.guild.members.me;
  if (!bot?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
    throw new RegistrationError('El bot perdió el permiso Gestionar roles.');
  }
  const previouslyAssigned = new Set(registration.assignedRoleIds || []);
  const removable = new Set([
    ...previouslyAssigned,
    ...(removeAllManagedRoles ? rules.flatMap(ruleRoles) : []),
  ]);
  const toRemove = [...removable].filter((id) => !desired.has(id) && member.roles.cache.has(id));
  const toAdd = [...desired].filter((id) => !member.roles.cache.has(id));
  for (const id of [...toAdd, ...toRemove]) {
    const role = member.guild.roles.cache.get(id);
    if (!role) {
      if (toAdd.includes(id)) throw new RegistrationError(`Falta un rol configurado (${id}).`);
      continue;
    }
    if (role.managed || role.position >= bot.roles.highest.position) {
      throw new RegistrationError(`El bot no puede gestionar el rol ${role.name}.`);
    }
  }
  if (toRemove.length) await member.roles.remove(toRemove, 'Verificación de gremio en Albion');
  const tracked = [...desired];
  if (tracked.length !== previouslyAssigned.size || tracked.some((id) => !previouslyAssigned.has(id))) {
    registration.assignedRoleIds = tracked;
    await registration.save();
  }
  if (toAdd.length) {
    await member.roles.add(toAdd, 'Verificación de gremio en Albion');
  }
  return { added: toAdd, removed: toRemove };
};

const applyPlayer = async ({ member, registration, player, config, rules }) => {
  const originalGuildId = await preserveRegisteredGuild(registration);
  const originalRule = rules.find((rule) => rule.entityType === 'guild' && rule.entityId === originalGuildId);
  const rule = originalRule && player.guildId === originalGuildId ? originalRule : null;
  const desired = new Set(rule ? ruleRoles(rule) : []);
  if (rule || !originalRule) clearDeparture(registration);
  const result = await reconcileRoles({
    member, registration, desired, rules,
    removeAllManagedRoles: Boolean(registration.departureConfirmedAt),
  });
  let nicknameUpdated = false;
  try {
    nicknameUpdated = await syncNickname(member, registration, player, rule);
  } catch (error) {
    logger.warn(`No se pudo cambiar el apodo Albion de ${member.id}:`, error?.message);
  }
  registration.playerName = player.name;
  registration.lastGuildId = player.guildId;
  registration.lastGuildName = player.guildName;
  registration.lastAllianceId = player.allianceId;
  registration.lastAllianceName = player.allianceName;
  registration.lastValidatedAt = new Date();
  registration.nextCheckAt = nextCheckAt(desired.size ? (config.checkIntervalMinutes || DEFAULT_INTERVAL_MINUTES) : 60);
  registration.lastError = null;
  registration.status = desired.size ? 'active' : 'unmatched';
  registration.updatedAt = new Date();
  await registration.save();
  if (result.added.length || result.removed.length) {
    await sendAudit(member.guild, config, '🔄 Roles de Albion actualizados', [
      { name: 'Miembro', value: `<@${member.id}>`, inline: true },
      { name: 'Personaje', value: clean(player.name), inline: true },
      { name: 'Gremio', value: clean(player.guildName || 'Sin gremio'), inline: true },
      { name: 'Añadidos', value: result.added.map((id) => `<@&${id}>`).join(', ') || 'Ninguno' },
      { name: 'Retirados', value: result.removed.map((id) => `<@&${id}>`).join(', ') || 'Ninguno' },
    ]);
  }
  return { ...result, desired, nicknameUpdated };
};

const registerPlayer = async ({ member, playerName }) => {
  const config = await getConfig(member.guild.id);
  if (!config?.enabled) throw new RegistrationError('El registro de Albion aún no está configurado.');
  const rules = await getRules(member.guild.id);
  if (!rules.length) throw new RegistrationError('Aún no hay gremios configurados.');
  const key = lockKey(member.guild.id, member.id);
  if (runningUsers.has(key)) throw new RegistrationError('Ya se está validando tu personaje. Espera un momento.');
  runningUsers.add(key);
  try {
    const player = await albionApi.findPlayerByName(config.region, playerName);
    const desired = matchingRoleIds(player, rules);
    if (!desired.size) throw new RegistrationError('Ese personaje no pertenece a ninguno de los gremios configurados.');
    const claimed = await AlbionRegistration.findOne({
      guildId: member.guild.id, region: config.region, playerId: player.id,
    });
    if (claimed && claimed.discordUserId !== member.id) {
      throw new RegistrationError('Ese personaje ya está vinculado a otra cuenta de Discord. Contacta a un administrador.');
    }
    let registration = await getRegistration(member.guild.id, member.id);
    if (registration && registration.playerId !== player.id) {
      throw new RegistrationError('Ya tienes otro personaje vinculado. Un administrador debe desvincularlo primero.');
    }
    if (registration) {
      const originalGuildId = await preserveRegisteredGuild(registration);
      if (originalGuildId && player.guildId !== originalGuildId) {
        throw new RegistrationError('Tu personaje ya no pertenece al gremio con el que te registraste. Debes volver a ese gremio o pedir a un administrador que desvincule tu registro.', 'registered_guild_changed');
      }
    }
    const isNew = !registration;
    if (isNew) {
      registration = new AlbionRegistration({
        guildId: member.guild.id, discordUserId: member.id, playerId: player.id,
        playerName: player.name, region: config.region,
        registeredGuildId: player.guildId,
        status: 'active',
      });
      await registration.save();
    }
    const result = await applyPlayer({ member, registration, player, config, rules });
    return { player, result, registration };
  } catch (error) {
    if (error?.code === 11000) {
      throw new RegistrationError('Este personaje ya está vinculado. Vuelve a intentarlo o consulta a un administrador.');
    }
    throw error;
  } finally {
    runningUsers.delete(key);
  }
};

const kickDepartedMember = async ({ member, registration, player, config }) => {
  if (!member.guild.members.me?.permissions?.has(PermissionFlagsBits.KickMembers)) {
    throw new RegistrationError('El bot necesita el permiso Expulsar miembros para completar la salida del gremio.', 'kick_permission_missing');
  }
  if (!member.kickable) {
    throw new RegistrationError('El bot no puede expulsar a este miembro. Revisa la jerarquía de roles y el propietario del servidor.', 'member_not_kickable');
  }
  await member.kick('Salida confirmada del gremio de Albion registrado');
  registration.status = 'discord_absent';
  registration.assignedRoleIds = [];
  registration.lastError = null;
  await registration.save();
  await sendAudit(member.guild, config, '🚪 Miembro expulsado por salida de gremio', [
    { name: 'Miembro', value: `<@${member.id}>`, inline: true },
    { name: 'Personaje', value: clean(player.name), inline: true },
    { name: 'Gremio actual', value: clean(player.guildName || 'Sin gremio') },
    { name: 'Motivo', value: 'La API de Albion confirmó la salida del gremio con el que se registró. Roles gestionados retirados y miembro expulsado, aunque ahora pertenezca a otro gremio configurado.' },
  ]);
};

const fetchMember = (guild, userId) => guild.members.fetch({ user: userId, force: true }).catch((error) => {
  if (error?.code === UNKNOWN_MEMBER) return null;
  throw error;
});

const markAbsent = async (registration, config) => {
  registration.status = 'discord_absent';
  registration.assignedRoleIds = [];
  registration.nextCheckAt = nextCheckAt(config.checkIntervalMinutes || DEFAULT_INTERVAL_MINUTES);
  await registration.save();
  return { status: 'discord_absent' };
};

const evaluateMismatch = (registration, candidateGuildId, now) => {
  const priorCount = registration.consecutiveMismatches || 0;
  const priorAt = registration.lastValidatedAt ? new Date(registration.lastValidatedAt) : new Date(0);
  const isSameCandidate = priorCount > 0 && registration.mismatchGuildId === candidateGuildId;
  const isSeparated = now - priorAt >= MISMATCH_RECHECK_MINUTES * 60_000;
  if (!isSameCandidate) return { count: 1, startedAt: now, validatedAt: now };
  return {
    count: Math.min(MIN_MISMATCH_CONFIRMATIONS, priorCount + Number(isSeparated)),
    startedAt: new Date(registration.mismatchStartedAt || registration.lastValidatedAt),
    validatedAt: isSeparated ? now : registration.lastValidatedAt,
  };
};

const confirmDeparture = async (registration, player, originalGuildId) => {
  const now = new Date();
  const candidateGuildId = player.guildId || null;
  const { count, startedAt, validatedAt } = evaluateMismatch(registration, candidateGuildId, now);
  const isConfirmed = count >= MIN_MISMATCH_CONFIRMATIONS && now - startedAt >= MISMATCH_GRACE_MINUTES * 60_000;
  if (isConfirmed) {
    registration.departureConfirmedAt = now;
    registration.departureGuildId = originalGuildId;
  } else {
    registration.consecutiveMismatches = count;
    registration.mismatchStartedAt = startedAt;
    registration.mismatchGuildId = candidateGuildId;
    registration.lastValidatedAt = validatedAt;
    registration.nextCheckAt = new Date(Math.max(
      now.getTime() + 60_000,
      new Date(validatedAt).getTime() + MISMATCH_RECHECK_MINUTES * 60_000,
    ));
    registration.lastError = null;
  }
  await registration.save();
  return isConfirmed;
};

const verifyMembership = async (guild, registration, config) => {
  const member = await fetchMember(guild, registration.discordUserId);
  if (!member) return markAbsent(registration, config);

  const player = await albionApi.getPlayer(registration.region, registration.playerId);
  const rules = await getRules(guild.id);
  const originalGuildId = await preserveRegisteredGuild(registration);
  const hasOriginalRule = rules.some((rule) => rule.entityType === 'guild' && rule.entityId === originalGuildId);
  const hasLeft = hasOriginalRule && player.guildId !== originalGuildId;
  if (!hasLeft) clearDeparture(registration);
  if (hasLeft && !registration.departureConfirmedAt && !await confirmDeparture(registration, player, originalGuildId)) {
    return { status: 'pending_confirmation', player };
  }

  const result = await applyPlayer({ member, registration, player, config, rules });
  if (!hasLeft) return { status: 'synced', player, result };
  if (!config.kickOnDeparture) return { status: 'departed', player, result };
  await kickDepartedMember({ member, registration, player, config });
  return { status: 'kicked', player, result };
};

const recordCheckFailure = async ({ guild, registration, config, error, previousError }) => {
  registration.lastError = String(error.message || error).slice(0, 500);
  registration.nextCheckAt = nextCheckAt(60);
  await registration.save().catch(() => {});
  if (!registration.departureConfirmedAt || registration.lastError === previousError) return;
  await sendAudit(guild, config, '⚠️ Salida de gremio pendiente de completar', [
    { name: 'Miembro', value: `<@${registration.discordUserId}>` },
    { name: 'Personaje', value: clean(registration.playerName) },
    { name: 'Error', value: clean(registration.lastError) },
    { name: 'Próximo intento', value: 'Dentro de una hora. Revisa los permisos y la jerarquía del bot.' },
  ]);
};

const checkRegistration = async (guild, registration) => {
  const key = lockKey(guild.id, registration.discordUserId);
  if (runningUsers.has(key)) return { status: 'busy' };
  runningUsers.add(key);
  const previousError = registration.lastError;
  let config;
  try {
    config = await getConfig(guild.id);
    if (!config?.enabled || config.region !== registration.region) return { status: 'disabled' };
    return await verifyMembership(guild, registration, config);
  } catch (error) {
    await recordCheckFailure({ guild, registration, config, error, previousError });
    throw error;
  } finally {
    runningUsers.delete(key);
  }
};

const acquireSweep = () => {
  let release;
  sweepRunning = new Promise((resolve) => { release = resolve; });
  return () => {
    sweepRunning = null;
    release();
  };
};

const checkSweepBatch = async (client, registrations) => {
  let checked = 0;
  for (const registration of registrations) {
    const guild = client.guilds.cache.get(registration.guildId);
    if (!guild) continue;
    try {
      await checkRegistration(guild, registration);
      checked += 1;
    } catch (error) {
      logger.warn(`Verificación Albion ${registration.guildId}/${registration.discordUserId}:`, error?.message);
    }
  }
  return checked;
};

const sweepRegistrations = async (client, limit = 20) => {
  if (sweepRunning || dailySweepsQueued) return 0;
  const release = acquireSweep();
  try {
    const due = await AlbionRegistration.find({
      status: { $in: ['pending', 'active', 'unmatched'] }, nextCheckAt: { $lte: new Date() },
    }).sort({ nextCheckAt: 1 }).limit(limit);
    return await checkSweepBatch(client, due);
  } finally {
    release();
  }
};

const checkAllBatches = async (client, batchSize) => {
  const guildIds = [...client.guilds.cache.keys()];
  if (guildIds.length === 0) return 0;
  let checked = 0;
  let cursor = null;
  let batch;
  do {
    const query = { guildId: { $in: guildIds }, ...(cursor && { _id: { $gt: cursor } }) };
    batch = await AlbionRegistration.find(query).sort({ _id: 1 }).limit(batchSize);
    cursor = batch.at(-1)?._id;
    checked += await checkSweepBatch(client, batch);
  } while (batch.length === batchSize);
  return checked;
};

const sweepAllRegistrations = async (client, batchSize = 20) => {
  if (!Number.isSafeInteger(batchSize) || batchSize < 1) {
    throw new RangeError('El tamaño del lote debe ser un entero positivo.');
  }
  dailySweepsQueued += 1;
  try {
    while (sweepRunning) await sweepRunning;
    const release = acquireSweep();
    try {
      return await checkAllBatches(client, batchSize);
    } finally {
      release();
    }
  } finally {
    dailySweepsQueued -= 1;
  }
};

const handleDiscordMemberJoin = async (member) => {
  const entry = await getRegistration(member.guild.id, member.id);
  if (!entry) return false;
  entry.status = 'active';
  entry.nextCheckAt = new Date();
  await entry.save();
  await checkRegistration(member.guild, entry);
  return true;
};

const handleDiscordMemberLeave = async (member) => {
  const entry = await getRegistration(member.guild.id, member.id);
  if (!entry) return false;
  entry.status = 'discord_absent';
  entry.assignedRoleIds = [];
  entry.nextCheckAt = nextCheckAt(DEFAULT_INTERVAL_MINUTES);
  await entry.save();
  return true;
};

const removeRegistration = async (guild, userId) => {
  const registration = await getRegistration(guild.id, userId);
  if (!registration) return false;
  const key = lockKey(guild.id, userId);
  if (runningUsers.has(key)) throw new RegistrationError('La cuenta se está verificando. Inténtalo en unos segundos.');
  runningUsers.add(key);
  try {
    const member = await guild.members.fetch(userId).catch(() => null);
    if (member && registration.assignedRoleIds.length) {
      const removable = registration.assignedRoleIds.filter((id) => member.roles.cache.has(id));
      if (removable.length) await member.roles.remove(removable, 'Desvinculación del registro Albion');
    }
    if (member && registration.managedNickname && member.nickname === registration.managedNickname && member.manageable) {
      await member.setNickname(registration.originalNickname || null, 'Desvinculación del registro Albion').catch((error) => {
        logger.warn(`No se pudo restaurar el apodo de ${userId}:`, error?.message);
      });
    }
    await AlbionRegistration.deleteOne({ _id: registration._id });
    const config = await getConfig(guild.id);
    await sendAudit(guild, config, '🗑️ Personaje desvinculado', [
      { name: 'Miembro', value: `<@${userId}>` },
      { name: 'Personaje', value: clean(registration.playerName) },
    ]);
    return true;
  } finally {
    runningUsers.delete(key);
  }
};

module.exports = {
  RegistrationError,
  MAX_RULES,
  checkRegistration,
  configure,
  getConfig,
  getRules,
  handleDiscordMemberJoin,
  handleDiscordMemberLeave,
  registerPlayer,
  removeGuildRule,
  removeRegistration,
  ruleRoles,
  ruleTag,
  saveGuildRule,
  setKickOnDeparture,
  sweepAllRegistrations,
  sweepRegistrations,
};
