const { MessageFlags } = require('discord.js');
const { parseRolesToNotify } = require('../../../shared/discord/role-mentions');
const { isValidHex } = require('../../../shared/hex-color');
const { parseUTCTime } = require('../../../shared/time');
const { UserError, isUserError } = require('../../../shared/user-error');
const { getTemplateByName } = require('../../templates/application/template-service');
const { openDraft } = require('../application/raid-draft-store');
const { getOrLoadRuntime } = require('../application/raid-lifecycle');
const { isHttpUrl, validateReminder } = require('../domain/raid-input');
const { canManageRaid, hasEnrollment } = require('../domain/raid-state');
const { emptyOverrides } = require('../domain/weapon-overrides');
const { overviewFor } = require('./raid-draft-panels');

const ROLE_INPUTS = {
  notify: {
    option: 'roles_to_notify',
    field: 'rolesToNotify',
    everyone: '⚠️ `@everyone` no está permitido.',
  },
  join: {
    option: 'roles_to_join',
    field: 'rolesToJoin',
    everyone: '⚠️ `@everyone` no puede usarse para restringir las inscripciones.',
  },
  excluded: {
    option: 'excluded_roles',
    field: 'excludedRoleIds',
    everyone: '⚠️ `@everyone` no puede excluirse de un raid.',
  },
};

const findEditableRaid = async ({ guild, member, options }) => {
  const raidId = options.getString('raid_id').toUpperCase().trim();
  const runtime = await getOrLoadRuntime({ raidId, guild });
  if (!runtime) throw new UserError(`No se encontró ningún raid activo con el ID **${raidId}**.`);
  if (runtime.raid.status !== 'active') {
    throw new UserError(`🔒 Las inscripciones del raid **#${raidId}** ya están cerradas.`);
  }
  if (!canManageRaid(runtime.raid, member)) throw new UserError('Solo el líder del raid puede editarlo.');
  return { raidId, raid: runtime.raid };
};

const readTimestamp = (time, current) => {
  if (!time) return current;
  try {
    return parseUTCTime(time);
  } catch (error) {
    throw new UserError(`Hora inválida: ${error.message}`);
  }
};

const readReminder = (requested, raid, eventTimestamp) => {
  const reminder = (requested ?? raid.reminder ?? '').trim();
  if (reminder === '' || reminder === '0') return null;
  try {
    return validateReminder(reminder, eventTimestamp, raid);
  } catch (error) {
    throw new UserError(`⚠️ ${error.message}`);
  }
};

const readColor = (requested, current) => {
  const color = requested ?? current ?? null;
  if (color && !isValidHex(color)) throw new UserError('⚠️ Color inválido. Usa `#FFFFFF`.');
  return color;
};

const readImage = (requested, current) => {
  const image = requested ?? current ?? null;
  if (!isHttpUrl(image)) throw new UserError('⚠️ La imagen debe usar una URL http o https válida.');
  return image;
};

const readRoles = ({ guild, options }, raid, input) => {
  const requested = options.getString(input.option);
  if (requested === null) return [...(raid[input.field] || [])];
  const { roleIds, unresolved, blockedEveryone } = parseRolesToNotify(requested, guild);
  if (blockedEveryone) throw new UserError(input.everyone);
  if (unresolved.length > 0) throw new UserError(`⚠️ No se encontraron estos roles: ${unresolved.join(', ')}`);
  return roleIds;
};

const buildTemplateFromRaid = (raid) => {
  const weapons = Object.fromEntries((raid.groups || []).map((group) => [group.groupKey, {
    displayName: group.displayName,
    defaultEmoji: group.emoji,
    max_players: group.maxPlayers,
    data: (raid.slots || [])
      .filter((slot) => slot.groupKey === group.groupKey)
      .map((slot) => ({
        name: slot.weaponName || slot.label,
        emoji: slot.emoji,
        units: slot.units,
        url: slot.url || '',
      })),
  }]));
  return { title: raid.title, description: raid.description, weapons };
};

const buildDraft = async (interaction, raidId, raid) => {
  const { guild, options, user } = interaction;
  const eventTimestamp = readTimestamp(options.getString('time'), raid.eventTimestamp);
  const color = readColor(options.getString('color'), raid.color);
  const image = readImage(options.getString('image'), raid.image);
  const finalReminder = readReminder(options.getString('reminder'), raid, eventTimestamp);
  const finalNotificationRoles = readRoles(interaction, raid, ROLE_INPUTS.notify);
  const finalJoinRoles = readRoles(interaction, raid, ROLE_INPUTS.join);
  const excludedRoleIds = readRoles(interaction, raid, ROLE_INPUTS.excluded);
  const template = await getTemplateByName(raid.templateName, guild.id) || buildTemplateFromRaid(raid);
  const weaponOverrides = JSON.parse(JSON.stringify(raid.weaponOverrides || emptyOverrides()));

  return {
    mode: 'edit',
    raidId,
    templateName: raid.templateName,
    template,
    eventTimestamp,
    time: options.getString('time') || raid.time,
    title: options.getString('title') ?? raid.title,
    color,
    image,
    description: options.getString('description') ?? raid.description,
    finalReminder,
    finalNotificationRoles,
    finalJoinRoles,
    excludedRoleIds,
    shouldSendMassDm: false,
    looters: options.getInteger('looters') ?? raid.looters?.max ?? 0,
    currentLooterCount: (raid.looters?.users || []).length,
    threadEnabled: options.getBoolean('thread') ?? raid.threadEnabled ?? false,
    guildId: guild.id,
    user,
    weaponOverrides,
    originalWeaponOverrides: JSON.stringify(weaponOverrides),
    weaponsLocked: hasEnrollment(raid),
  };
};

async function executeEditSubcommand(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const { raidId, raid } = await findEditableRaid(interaction);
    const draft = openDraft(interaction.id, await buildDraft(interaction, raidId, raid));
    await interaction.editReply(overviewFor(draft, interaction.id));
  } catch (error) {
    if (!isUserError(error)) throw error;
    await interaction.editReply({ content: error.message });
  }
}

module.exports = { executeEditSubcommand };
