const { MessageFlags } = require('discord.js');
const { parseUTCTime } = require('../../../shared/time');
const { isValidHex } = require('../../../shared/hex-color');
const { emptyOverrides } = require('../domain/weapon-overrides');
const { parseRolesToNotify } = require('../../../shared/discord/role-mentions');
const { getTemplateByName } = require('../../templates/application/template-service');
const raidState = require('../domain/raid-state');
const { getOrLoadRuntime } = require('../application/raid-lifecycle');
const { isHttpUrl, validateReminder } = require('../domain/raid-input');
const { pendingRaids } = require('../application/raid-draft-store');
const { overviewFor } = require('./raid-draft-panels');

async function executeEditSubcommand(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const raidId = interaction.options.getString('raid_id').toUpperCase().trim();
  const runtime = await getOrLoadRuntime({ raidId, guild: interaction.guild });
  if (!runtime) {
    return interaction.editReply({ content: `No se encontró ningún raid activo con el ID **${raidId}**.` });
  }
  if (runtime.raid.status !== 'active') {
    return interaction.editReply({ content: `🔒 Las inscripciones del raid **#${raidId}** ya están cerradas.` });
  }
  if (!raidState.canManageRaid(runtime.raid, interaction.member)) {
    return interaction.editReply({ content: 'Solo el líder del raid puede editarlo.' });
  }

  const requestedTime = interaction.options.getString('time');
  const requestedColor = interaction.options.getString('color');
  const requestedImage = interaction.options.getString('image');
  const requestedReminder = interaction.options.getString('reminder');
  const requestedRoles = interaction.options.getString('roles_to_notify');
  const requestedJoinRoles = interaction.options.getString('roles_to_join');
  const requestedExcludedRoles = interaction.options.getString('excluded_roles');

  const time = requestedTime || runtime.raid.time;
  let eventTimestamp = runtime.raid.eventTimestamp;
  try {
    if (requestedTime) eventTimestamp = parseUTCTime(requestedTime);
  } catch (error) {
    return interaction.editReply({ content: `Hora inválida: ${error.message}` });
  }

  const color = requestedColor ?? runtime.raid.color ?? null;
  const image = requestedImage ?? runtime.raid.image ?? null;
  const finalReminder = requestedReminder === null
    ? runtime.raid.reminder || null
    : requestedReminder.trim() === '' || requestedReminder.trim() === '0'
      ? null
      : requestedReminder.trim();
  try {
    if (color && !isValidHex(color)) throw new Error('Color inválido. Usa `#FFFFFF`.');
    if (!isHttpUrl(image)) throw new Error('La imagen debe usar una URL http o https válida.');
    validateReminder(finalReminder, eventTimestamp);
  } catch (error) {
    return interaction.editReply({ content: `⚠️ ${error.message}` });
  }

  let finalNotificationRoles = Array.from(runtime.raid.rolesToNotify || []);
  if (requestedRoles !== null) {
    const parsed = parseRolesToNotify(requestedRoles, interaction.guild);
    if (parsed.blockedEveryone || parsed.unresolved.length > 0) {
      return interaction.editReply({
        content: parsed.blockedEveryone
          ? '⚠️ `@everyone` no está permitido.'
          : `⚠️ No se encontraron estos roles: ${parsed.unresolved.join(', ')}`,
      });
    }
    finalNotificationRoles = parsed.roleIds;
  }

  let finalJoinRoles = Array.from(runtime.raid.rolesToJoin || []);
  if (requestedJoinRoles !== null) {
    const parsed = parseRolesToNotify(requestedJoinRoles, interaction.guild);
    if (parsed.blockedEveryone || parsed.unresolved.length > 0) {
      return interaction.editReply({
        content: parsed.blockedEveryone
          ? '⚠️ `@everyone` no puede usarse para restringir las inscripciones.'
          : `⚠️ No se encontraron estos roles: ${parsed.unresolved.join(', ')}`,
      });
    }
    finalJoinRoles = parsed.roleIds;
  }

  let excludedRoleIds = Array.from(runtime.raid.excludedRoleIds || []);
  if (requestedExcludedRoles !== null) {
    const parsed = parseRolesToNotify(requestedExcludedRoles, interaction.guild);
    if (parsed.blockedEveryone || parsed.unresolved.length > 0) {
      return interaction.editReply({
        content: parsed.blockedEveryone
          ? '⚠️ `@everyone` no puede excluirse de un raid.'
          : `⚠️ No se encontraron estos roles: ${parsed.unresolved.join(', ')}`,
      });
    }
    excludedRoleIds = parsed.roleIds;
  }

  let template = await getTemplateByName(runtime.raid.templateName, interaction.guild.id);
  if (!template) {
    const weapons = {};
    for (const group of runtime.raid.groups || []) {
      weapons[group.groupKey] = {
        displayName: group.displayName,
        defaultEmoji: group.emoji,
        max_players: group.maxPlayers,
        data: (runtime.raid.slots || [])
          .filter((slot) => slot.groupKey === group.groupKey)
          .map((slot) => ({
            name: slot.weaponName || slot.label,
            emoji: slot.emoji,
            units: slot.units,
            url: slot.url || '',
          })),
      };
    }
    template = { title: runtime.raid.title, description: runtime.raid.description, weapons };
  }

  const hasMembers = (runtime.raid.slots || []).some((slot) => (slot.users || []).length > 0)
    || (runtime.raid.waitlist || []).length > 0
    || (runtime.raid.cannotGo || []).length > 0
    || (runtime.raid.looters?.users || []).length > 0;
  const weaponOverrides = JSON.parse(JSON.stringify(runtime.raid.weaponOverrides || emptyOverrides()));
  const requestedLooters = interaction.options.getInteger('looters');
  const requestedThread = interaction.options.getBoolean('thread');

  pendingRaids.set(interaction.id, {
    mode: 'edit',
    raidId,
    templateName: runtime.raid.templateName,
    template,
    eventTimestamp,
    time,
    title: interaction.options.getString('title') ?? runtime.raid.title,
    color,
    image,
    description: interaction.options.getString('description') ?? runtime.raid.description,
    finalReminder,
    finalNotificationRoles,
    finalJoinRoles,
    excludedRoleIds,
    shouldSendMassDm: false,
    looters: requestedLooters ?? runtime.raid.looters?.max ?? 0,
    currentLooterCount: (runtime.raid.looters?.users || []).length,
    threadEnabled: requestedThread ?? runtime.raid.threadEnabled ?? false,
    guildId: interaction.guild.id,
    user: interaction.user,
    weaponOverrides,
    originalWeaponOverrides: JSON.stringify(weaponOverrides),
    weaponsLocked: hasMembers,
  });
  setTimeout(() => pendingRaids.delete(interaction.id), 15 * 60 * 1000);

  await interaction.editReply(overviewFor(pendingRaids.get(interaction.id), interaction.id));
}

module.exports = { executeEditSubcommand };
