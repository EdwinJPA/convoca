const { MessageFlags, PermissionFlagsBits } = require('discord.js');
const { parseRolesToNotify } = require('../../../shared/discord/role-mentions');
const { createErrorEmbed, createWarningEmbed, safeReply } = require('../../../shared/discord/status-embeds');
const { isValidHex } = require('../../../shared/hex-color');
const { parseMinutes, parseUTCTime } = require('../../../shared/time');
const { checkAuthorizedRole } = require('../../permissions/application/role-check');
const { getOrCreateServer } = require('../../servers/application/server-service');
const { getTemplateByName } = require('../../templates/application/template-service');
const { getCategoryIdForChannel, resolveActivityChannel } = require('../application/activity-channel');
const { openDraft } = require('../application/raid-draft-store');
const { isHttpUrl, shouldNotifyRolesByDefault } = require('../domain/raid-input');
const { emptyOverrides } = require('../domain/weapon-overrides');
const { overviewFor } = require('./raid-draft-panels');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('raids');

const EVERYONE_TITLE = '@everyone No Admitido';

class CreateRejection extends Error {
  constructor(embed) {
    super(embed.data.title);
    this.embed = embed;
  }
}

const buildHint = (hint) => (hint ? [{ ...hint, inline: false }] : []);

const reject = (title, description, hint) => {
  throw new CreateRejection(createErrorEmbed(title, description, buildHint(hint)));
};

const assertAuthorized = async (interaction) => {
  const isAuthorized = await checkAuthorizedRole(interaction)
    || interaction.member.permissions.has(PermissionFlagsBits.Administrator);
  if (!isAuthorized) {
    reject('Acceso denegado', 'No tienes un rol autorizado para usar el comando /raid en este servidor.\nPide a un administrador que te agregue a la lista de roles autorizados.');
  }
};

const readChannel = (interaction, category) => {
  try {
    return resolveActivityChannel({
      invokedChannel: interaction.channel,
      selectedCategory: category,
      selectedChannel: interaction.options.getChannel('activity_channel'),
    });
  } catch (error) {
    return reject('Ubicación de actividad inválida', error.message);
  }
};

const readVisibilityRole = ({ guild, options }) => {
  const role = options.getRole('voice_visibility_role');
  if (role?.id === guild.id) reject(EVERYONE_TITLE, 'El rol `@everyone` no puede usarse para ver la sala del raid.');
  return role?.id || null;
};

const readTemplate = async ({ guild, options }) => {
  const name = options.getString('template');
  const template = await getTemplateByName(name, guild.id);
  return template || reject('Plantilla No Encontrada', `No se encontró la plantilla "${name}" en este servidor.`, {
    name: 'Solución',
    value: 'Verifica que el nombre de la plantilla sea correcto o crea una nueva plantilla.',
  });
};

const readEventTimestamp = (time) => {
  try {
    return parseUTCTime(time);
  } catch (error) {
    return reject('Error en el Tiempo del Evento', `Error procesando la hora del evento: ${error.message}`, {
      name: 'Formato Correcto',
      value: 'Usa el formato HH:MM en UTC: `17:00`, `21:30`, `09:00`',
    });
  }
};

const readReminderDelay = (reminder) => {
  try {
    return parseMinutes(reminder);
  } catch (error) {
    return reject('Error en el Tiempo del Recordatorio', `Error procesando el tiempo del recordatorio: ${error.message}`, {
      name: 'Formato Correcto',
      value: 'Usa minutos u horas: `10`, `30m`, `1h`',
    });
  }
};

const readReminder = (reminder, eventTimestamp) => {
  if (!reminder) return null;
  const untilEvent = eventTimestamp * 1000 - Date.now();
  if (readReminderDelay(reminder) >= untilEvent) {
    throw new CreateRejection(createWarningEmbed(
      'Tiempo de Recordatorio Inválido',
      'El recordatorio debe programarse antes de la hora del evento.',
      buildHint({
        name: 'Ejemplo',
        value: `Para un evento en ${Math.round(untilEvent / 60_000)} minutos, el recordatorio máximo permitido es ${Math.floor((untilEvent - 60_000) / 60_000)} minutos`,
      }),
    ));
  }
  return reminder;
};

const readColor = (color) => {
  if (color && !isValidHex(color)) {
    reject('Color Inválido', 'El color proporcionado no es válido.', {
      name: 'Formato Correcto',
      value: 'Usa el formato hexadecimal: `#FFFFFF`, `#FF0000`, `#00FF00`',
    });
  }
  return color || null;
};

const readImage = (image) => {
  if (!isHttpUrl(image)) reject('Imagen inválida', 'La imagen debe usar una URL http o https válida.');
  return image || null;
};

const ROLE_INPUTS = {
  notify: {
    option: 'roles_to_notify',
    everyone: 'El rol `@everyone` no se puede usar en `roles_to_notify`.',
    everyoneHint: {
      name: 'Qué hacer',
      value: 'Indica los roles concretos que deben enterarse del raid. Si quieres avisar a todo el servidor, menciona `@everyone` tú en el canal al publicar el raid.',
    },
    unresolved: 'No se pudieron identificar estos roles',
    unresolvedHint: {
      name: 'Cómo indicarlos',
      value: 'Separa los roles con comas. Puedes usar menciones (`@Tank`), IDs o el nombre exacto del rol.\nEjemplo: `@Tank, Healer, 123456789012345678`',
    },
  },
  join: {
    option: 'roles_to_join',
    everyone: 'El rol `@everyone` no puede usarse para restringir las inscripciones.',
    unresolved: 'No se pudieron identificar estos roles para inscribirse',
  },
  excluded: {
    option: 'excluded_roles',
    everyone: 'El rol `@everyone` no puede excluirse de un raid.',
    unresolved: 'No se pudieron identificar estos roles excluidos',
  },
};

const readRoles = ({ guild, options }, input) => {
  const { roleIds, unresolved, blockedEveryone } = parseRolesToNotify(options.getString(input.option), guild);
  if (blockedEveryone) reject(EVERYONE_TITLE, input.everyone, input.everyoneHint);
  if (unresolved.length > 0) {
    const names = unresolved.map((role) => `\`${role}\``).join(', ');
    reject('Roles No Encontrados', `${input.unresolved}: ${names}`, input.unresolvedHint);
  }
  return roleIds;
};

const readNotificationRoles = (interaction, template) => {
  const requested = readRoles(interaction, ROLE_INPUTS.notify);
  const usesTemplateRoles = !String(interaction.options.getString('roles_to_notify') || '').trim();
  if (!usesTemplateRoles) return requested;
  return [...new Set(template.roles || [])].filter((roleId) => String(roleId) !== interaction.guild.id);
};

const buildDraft = async (interaction) => {
  const { guild, options, user } = interaction;
  const category = options.getChannel('activity_category');
  const channel = readChannel(interaction, category);
  const voiceVisibilityRoleId = readVisibilityRole(interaction);

  await getOrCreateServer(guild.id, guild.name);
  const template = await readTemplate(interaction);
  const time = options.getString('time');
  const eventTimestamp = readEventTimestamp(time);
  const finalReminder = readReminder(options.getString('reminder') || template.reminder, eventTimestamp);
  const color = readColor(options.getString('color') || template.color);
  const image = readImage(options.getString('image') || template.image);
  const finalNotificationRoles = readNotificationRoles(interaction, template);

  return {
    mode: 'create',
    templateName: options.getString('template'),
    template,
    eventTimestamp,
    time,
    title: options.getString('title'),
    color,
    image,
    description: options.getString('description'),
    finalReminder,
    finalNotificationRoles,
    finalJoinRoles: readRoles(interaction, ROLE_INPUTS.join),
    excludedRoleIds: readRoles(interaction, ROLE_INPUTS.excluded),
    voiceVisibilityRoleId,
    shouldSendMassDm: shouldNotifyRolesByDefault(finalNotificationRoles),
    looters: options.getInteger('looters'),
    threadEnabled: options.getBoolean('thread') ?? false,
    activityChannelId: channel.id,
    activityCategoryId: category?.id || getCategoryIdForChannel(guild, channel),
    voiceCategoryId: category?.id || null,
    guildId: guild.id,
    user,
    weaponOverrides: emptyOverrides(),
  };
};

const buildFailureEmbed = (error) => {
  if (error instanceof CreateRejection) return error.embed;
  logger.error('Error en comando raid create:', error);
  return createErrorEmbed('Error del Sistema', 'Hubo un error ejecutando el comando de raid.', buildHint({
    name: 'Solución',
    value: 'Intenta ejecutar el comando de nuevo. Si el problema persiste, contacta al soporte.',
  }));
};

async function executeCreateSubcommand(interaction) {
  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await assertAuthorized(interaction);
    const draft = openDraft(interaction.id, await buildDraft(interaction));
    await interaction.editReply(overviewFor(draft, interaction.id));
  } catch (error) {
    await safeReply(interaction, { embeds: [buildFailureEmbed(error)], flags: MessageFlags.Ephemeral });
  }
}

module.exports = { executeCreateSubcommand };
