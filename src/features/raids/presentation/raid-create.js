const { MessageFlags, PermissionFlagsBits } = require('discord.js');
const { parseUTCTime, parseMinutes } = require('../../../shared/time');
const { isValidHex } = require('../../../shared/hex-color');
const { emptyOverrides } = require('../domain/weapon-overrides');
const { parseRolesToNotify } = require('../../../shared/discord/role-mentions');
const { getTemplateByName } = require('../../templates/application/template-service');
const { getOrCreateServer } = require('../../servers/application/server-service');
const {
  createErrorEmbed,
  createWarningEmbed,
  safeReply,
} = require('../../../shared/discord/status-embeds');
const { checkAuthorizedRole } = require('../../permissions/application/role-check');
const {
  resolveActivityChannel,
  getCategoryIdForChannel,
} = require('../application/activity-channel');
const { isHttpUrl, shouldNotifyRolesByDefault } = require('../domain/raid-input');
const { pendingRaids } = require('../application/raid-draft-store');
const { overviewFor } = require('./raid-draft-panels');

async function executeCreateSubcommand(interaction) {
  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const hasAuthorizedRole = await checkAuthorizedRole(interaction);
    const isAdministrator = interaction.member.permissions.has(PermissionFlagsBits.Administrator);
    if (!isAdministrator && !hasAuthorizedRole) {
      const errorEmbed = createErrorEmbed(
        'Acceso denegado',
        'No tienes un rol autorizado para usar el comando /raid en este servidor.\nPide a un administrador que te agregue a la lista de roles autorizados.'
      );
      await safeReply(interaction, { embeds: [errorEmbed], flags: MessageFlags.Ephemeral });
      return;
    }

    const templateName = interaction.options.getString("template");
    const title = interaction.options.getString("title");
    const time = interaction.options.getString("time");
    const color = interaction.options.getString("color");
    const image = interaction.options.getString("image");
    const description = interaction.options.getString("description");
    const reminder = interaction.options.getString("reminder");
    const rolesToNotifyInput = interaction.options.getString("roles_to_notify");
    const rolesToJoinInput = interaction.options.getString("roles_to_join");
    const excludedRolesInput = interaction.options.getString('excluded_roles');
    const voiceVisibilityRole = interaction.options.getRole('voice_visibility_role');
    const activityCategory = interaction.options.getChannel('activity_category');
    const activityChannel = interaction.options.getChannel('activity_channel');
    const looters = interaction.options.getInteger("looters");
    const threadEnabled = interaction.options.getBoolean("thread") ?? false;
    const user = interaction.user;
    const guildId = interaction.guild.id;

    let targetActivityChannel;
    try {
      targetActivityChannel = resolveActivityChannel({
        invokedChannel: interaction.channel,
        selectedCategory: activityCategory,
        selectedChannel: activityChannel,
      });
    } catch (channelError) {
      return await safeReply(interaction, {
        embeds: [createErrorEmbed('Ubicación de actividad inválida', channelError.message)],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (voiceVisibilityRole?.id === guildId) {
      return await safeReply(interaction, {
        embeds: [createErrorEmbed(
          '@everyone No Admitido',
          'El rol `@everyone` no puede usarse para ver la sala del raid.'
        )],
        flags: MessageFlags.Ephemeral,
      });
    }

    await getOrCreateServer(guildId, interaction.guild.name);

    const template = await getTemplateByName(templateName, guildId);

    if (!template) {
      const errorEmbed = createErrorEmbed(
        "Plantilla No Encontrada",
        `No se encontró la plantilla "${templateName}" en este servidor.`,
        [{
          name: "Solución",
          value: "Verifica que el nombre de la plantilla sea correcto o crea una nueva plantilla.",
          inline: false
        }]
      );
      return await safeReply(interaction, {
        embeds: [errorEmbed],
        flags: MessageFlags.Ephemeral,
      });
    }

    let eventTimestamp;
    try {
      eventTimestamp = parseUTCTime(time);
    } catch (timeError) {
      const errorEmbed = createErrorEmbed(
        "Error en el Tiempo del Evento",
        `Error procesando la hora del evento: ${timeError.message}`,
        [{
          name: "Formato Correcto",
          value: "Usa el formato HH:MM en UTC: `17:00`, `21:30`, `09:00`",
          inline: false
        }]
      );
      return await safeReply(interaction, {
        embeds: [errorEmbed],
        flags: MessageFlags.Ephemeral,
      });
    }

    const finalColor = color || template.color || null;
    const finalImage = image || template.image || null;
    const finalReminder = reminder || template.reminder || null;

    if (finalReminder) {
      let reminderTimeMs;
      try {
        reminderTimeMs = parseMinutes(finalReminder);
      } catch (reminderError) {
        const errorEmbed = createErrorEmbed(
          "Error en el Tiempo del Recordatorio",
          `Error procesando el tiempo del recordatorio: ${reminderError.message}`,
          [{
            name: "Formato Correcto",
            value: "Usa minutos u horas: `10`, `30m`, `1h`",
            inline: false
          }]
        );
        return await safeReply(interaction, {
          embeds: [errorEmbed],
          ephemeral: true,
        });
      }

      const msUntilEvent = eventTimestamp * 1000 - Date.now();
      if (reminderTimeMs >= msUntilEvent) {
        const warningEmbed = createWarningEmbed(
          "Tiempo de Recordatorio Inválido",
          "El recordatorio debe programarse antes de la hora del evento.",
          [{
            name: "Ejemplo",
            value: `Para un evento en ${Math.round(msUntilEvent / 60000)} minutos, el recordatorio máximo permitido es ${Math.floor((msUntilEvent - 60000) / 60000)} minutos`,
            inline: false
          }]
        );
        return await safeReply(interaction, {
          embeds: [warningEmbed],
          flags: MessageFlags.Ephemeral,
        });
      }
      if (reminderTimeMs <= 0) {
        const warningEmbed = createWarningEmbed(
          "Tiempo de Recordatorio Inválido",
          "El tiempo del recordatorio debe ser mayor a 0.",
          [{
            name: "Ejemplo",
            value: "Usa números como: `5`, `10`, `30`",
            inline: false
          }]
        );
        return await safeReply(interaction, {
          embeds: [warningEmbed],
          flags: MessageFlags.Ephemeral,
        });
      }
    }

    if (finalColor && !isValidHex(finalColor)) {
      const errorEmbed = createErrorEmbed(
        "Color Inválido",
        "El color proporcionado no es válido.",
        [{
          name: "Formato Correcto",
          value: "Usa el formato hexadecimal: `#FFFFFF`, `#FF0000`, `#00FF00`",
          inline: false
        }]
      );
      return await safeReply(interaction, {
        embeds: [errorEmbed],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (!isHttpUrl(finalImage)) {
      const errorEmbed = createErrorEmbed(
        'Imagen inválida',
        'La imagen debe usar una URL http o https válida.'
      );
      return await safeReply(interaction, {
        embeds: [errorEmbed],
        flags: MessageFlags.Ephemeral,
      });
    }

    const {
      roleIds: parsedNotificationRoles,
      unresolved: unresolvedRoles,
      blockedEveryone,
    } = parseRolesToNotify(rolesToNotifyInput, interaction.guild);
    const {
      roleIds: parsedJoinRoles,
      unresolved: unresolvedJoinRoles,
      blockedEveryone: blockedEveryoneForJoin,
    } = parseRolesToNotify(rolesToJoinInput, interaction.guild);
    const {
      roleIds: parsedExcludedRoles,
      unresolved: unresolvedExcludedRoles,
      blockedEveryone: blockedEveryoneForExcluded,
    } = parseRolesToNotify(excludedRolesInput, interaction.guild);
    const usesTemplateRoles = !String(rolesToNotifyInput || '').trim();
    const finalNotificationRoles = usesTemplateRoles
      ? [...new Set(Array.isArray(template.roles) ? template.roles : [])]
        .filter((roleId) => String(roleId) !== guildId)
      : parsedNotificationRoles;
    const shouldSendMassDm = shouldNotifyRolesByDefault(finalNotificationRoles);

    if (blockedEveryone) {
      const errorEmbed = createErrorEmbed(
        "@everyone No Admitido",
        "El rol `@everyone` no se puede usar en `roles_to_notify`.",
        [{
          name: "Qué hacer",
          value: "Indica los roles concretos que deben enterarse del raid. Si quieres avisar a todo el servidor, menciona `@everyone` tú en el canal al publicar el raid.",
          inline: false,
        }]
      );
      return await safeReply(interaction, {
        embeds: [errorEmbed],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (unresolvedRoles.length > 0) {
      const errorEmbed = createErrorEmbed(
        "Roles No Encontrados",
        `No se pudieron identificar estos roles: ${unresolvedRoles.map((r) => `\`${r}\``).join(", ")}`,
        [{
          name: "Cómo indicarlos",
          value: "Separa los roles con comas. Puedes usar menciones (`@Tank`), IDs o el nombre exacto del rol.\nEjemplo: `@Tank, Healer, 123456789012345678`",
          inline: false,
        }]
      );
      return await safeReply(interaction, {
        embeds: [errorEmbed],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (blockedEveryoneForJoin) {
      return await safeReply(interaction, {
        embeds: [createErrorEmbed(
          '@everyone No Admitido',
          'El rol `@everyone` no puede usarse para restringir las inscripciones.'
        )],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (unresolvedJoinRoles.length > 0) {
      return await safeReply(interaction, {
        embeds: [createErrorEmbed(
          'Roles No Encontrados',
          `No se pudieron identificar estos roles para inscribirse: ${unresolvedJoinRoles.map((role) => `\`${role}\``).join(', ')}`
        )],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (blockedEveryoneForExcluded) {
      return await safeReply(interaction, {
        embeds: [createErrorEmbed('@everyone No Admitido', 'El rol `@everyone` no puede excluirse de un raid.')],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (unresolvedExcludedRoles.length > 0) {
      return await safeReply(interaction, {
        embeds: [createErrorEmbed(
          'Roles No Encontrados',
          `No se pudieron identificar estos roles excluidos: ${unresolvedExcludedRoles.map((role) => `\`${role}\``).join(', ')}`
        )],
        flags: MessageFlags.Ephemeral,
      });
    }

    const weaponOverrides = emptyOverrides();
    pendingRaids.set(interaction.id, {
      mode: 'create',
      templateName,
      template,
      eventTimestamp,
      time,
      title,
      color: finalColor,
      image: finalImage,
      description,
      finalReminder,
      finalNotificationRoles,
      finalJoinRoles: parsedJoinRoles,
      excludedRoleIds: parsedExcludedRoles,
      voiceVisibilityRoleId: voiceVisibilityRole?.id || null,
      shouldSendMassDm,
      looters,
      threadEnabled,
      activityChannelId: targetActivityChannel.id,
      activityCategoryId: activityCategory?.id || getCategoryIdForChannel(interaction.guild, targetActivityChannel),
      voiceCategoryId: activityCategory?.id || null,
      guildId,
      user,
      weaponOverrides,
    });
    setTimeout(() => pendingRaids.delete(interaction.id), 15 * 60 * 1000);

    await interaction.editReply(overviewFor(pendingRaids.get(interaction.id), interaction.id));
  } catch (error) {
    console.error('[ERROR] Error en comando raid create:', error);
    const errorEmbed = createErrorEmbed(
      "Error del Sistema",
      "Hubo un error ejecutando el comando de raid.",
      [{
        name: "Solución",
        value: "Intenta ejecutar el comando de nuevo. Si el problema persiste, contacta al soporte.",
        inline: false
      }]
    );
    await safeReply(interaction, {
      embeds: [errorEmbed],
      flags: MessageFlags.Ephemeral,
    });
  }
}

module.exports = { executeCreateSubcommand };
