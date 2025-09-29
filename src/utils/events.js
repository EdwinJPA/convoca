const { InteractionType, Events, EmbedBuilder } = require("discord.js");
const { client } = require("./client");
const { embedsMap } = require("../utils/embed");
const { getOrCreateServer } = require("../services/serverService");
const { filterCommand } = require("./commandFilter");
const ClaimService = require("../services/claimService");

// Import template command
const templateCommand = require("../commands/utility/template");

const getEvents = () => {
  client.once(Events.ClientReady, async (readyClient) => {
    console.log(`El bot ${readyClient.user.tag} está listo.`);

    try {
      const guilds = readyClient.guilds.cache;
      for (const [guildId, guild] of guilds) {
        await getOrCreateServer(guildId, guild.name);
      }
      console.log('[INFO] Servidores registrados en la base de datos');
    } catch (error) {
      console.error('[ERROR] Error al registrar servidores:', error);
    }

    try {
      await ClaimService.cleanupOrphanReminders();
    } catch (error) {
      console.error('[ERROR] Error en limpieza de recordatorios huérfanos:', error);
    }
  });

  client.on(Events.GuildCreate, async (guild) => {
    try {
      await getOrCreateServer(guild.id, guild.name);
      console.log(`[INFO] Bot añadido al servidor: ${guild.name} (${guild.id})`);
    } catch (error) {
      console.error('[ERROR] Error al procesar nuevo servidor:', error);
    }
  });

  client.on(Events.MessageCreate, async (message) => {
    if (message.author.bot) return;

    if (!message.guild) return;

    const hexPattern = /(?:41[\s]?56[\s]?41[\s]?5F|AVA_TEMPLE)/i;

    if (hexPattern.test(message.content)) {
      try {
        console.log(`[AUTO-DECODE] Datos hex detectados en mensaje de ${message.author.tag}`);
        await processHexMessage(message);
      } catch (error) {
        console.error('[ERROR] Error procesando mensaje hex automático:', error);
      }
    }
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (interaction.isChatInputCommand()) {
      const shouldExecute = await filterCommand(interaction);
      if (!shouldExecute) {
        return;
      }

      if (!interaction.client.commands) {
        console.error("interaction.client.commands no está definido");
        return;
      }

      const command = interaction.client.commands.get(interaction.commandName);

      if (!command) {
        console.error(
          `No se encontró un comando identificado con ${interaction.commandName}.`
        );
        return;
      }

      try {
        await command.execute(interaction);
      } catch (error) {
        console.error(error);
        if (interaction.replied || interaction.deferred) {
          await interaction.followUp({
            content: "Hubo un error ejecutando el comando",
            ephemeral: true,
          });
        } else {
          await interaction.reply({
            content: "Hubo un error ejecutando el comando",
            ephemeral: true,
          });
        }
      }
    }

    if (interaction.isAutocomplete()) {
      const command = interaction.client.commands.get(interaction.commandName);

      if (!command) {
        console.error(
          `No se encontró un comando identificado con ${interaction.commandName}.`
        );
        return;
      }

      try {
        await command.autocomplete(interaction);
      } catch (error) {
        console.error(error);
      }
    }

    if (interaction.isStringSelectMenu()) {
      if (interaction.customId.startsWith("template_weapon_select_")) {
        await templateCommand.handleSelectMenu(interaction);
        return;
      }


      if (interaction.customId.startsWith("template_weapon_category_")) {
        console.log('[DEBUG] Eventos: Selección de categoría de armas detectada:', interaction.customId);
        await templateCommand.handleSelectMenu(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_emoji_category_")) {
        console.log('[DEBUG] Eventos: Selección de categoría de emoji detectada:', interaction.customId);
        await templateCommand.handleSelectMenu(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_emoji_weapon_")) {
        console.log('[DEBUG] Eventos: Selección de arma para emoji detectada:', interaction.customId);
        await templateCommand.handleSelectMenu(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_multi_category_")) {
        console.log('[DEBUG] Eventos: Selección múltiple de categoría detectada:', interaction.customId);
        await templateCommand.handleSelectMenu(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_change_category_")) {
        console.log('[DEBUG] Eventos: Cambiar categoría detectado:', interaction.customId);
        await templateCommand.handleSelectMenu(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_add_more_weapons_")) {
        console.log('[DEBUG] Eventos: Agregar más armas detectado:', interaction.customId);
        await templateCommand.handleSelectMenu(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_add_weapons_")) {
        console.log('[DEBUG] Eventos: Agregar armas detectado:', interaction.customId);
        await templateCommand.handleSelectMenu(interaction);
        return;
      }



      if (interaction.customId.startsWith("template_categories_prev_") || interaction.customId.startsWith("template_categories_next_")) {
        await templateCommand.handleBackToMain(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_emoji_category_select_")) {
        await templateCommand.handleEmojiCategorySelect(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_emoji_select_")) {
        await templateCommand.handleEmojiSelect(interaction);
        return;
      }

      // Group selects para edición de grupos de armas
      if (interaction.customId.includes("select_weapon_") ||
        interaction.customId.includes("back_to_group_") ||
        interaction.customId.startsWith("modify_weapon_select_")) {
        console.log('[DEBUG] Events: Redirigiendo group select a templateCommand.handleSelectMenu');
        await templateCommand.handleSelectMenu(interaction);
        return;
      }

      // Template select menus - usar comando unificado
      if (interaction.customId.startsWith("template_") ||
        interaction.customId === "edit_template_select" ||
        interaction.customId === "edit_weapon_category_select") {
        await templateCommand.handleSelectMenu(interaction);
        return;
      }

      // Category select para añadir armas a grupos
      if (interaction.customId.startsWith("category_select_for_group_")) {
        await templateCommand.handleCategorySelectForGroup(interaction);
        return;
      }

      // Weapon select para añadir armas específicas a grupos
      if (interaction.customId.startsWith("weapon_select_for_group_")) {
        await templateCommand.handleWeaponSelectForGroup(interaction);
        return;
      }

      // Remove weapons select para eliminar armas específicas de grupos
      if (interaction.customId.startsWith("remove_weapons_select_")) {
        await templateCommand.handleRemoveWeaponsSelect(interaction);
        return;
      }

      // Direct weapon select para añadir armas directamente sin categorías
      if (interaction.customId.startsWith("direct_weapon_select_")) {
        await templateCommand.handleDirectWeaponSelect(interaction);
        return;
      }
    }

    if (interaction.isButton()) {
      if (interaction.customId === "template_continue") {
        await interaction.reply({
          content: "Por favor selecciona al menos una arma para continuar.",
          ephemeral: true
        });
        return;
      }

      if (interaction.customId === "template_add_category") {
        await templateCommand.handleAddCategory(interaction);
        return;
      }

      if (interaction.customId === "template_edit_category") {
        await templateCommand.handleEditCategory(interaction);
        return;
      }

      if (interaction.customId === "template_remove_category") {
        await templateCommand.handleRemoveCategory(interaction);
        return;
      }

      if (interaction.customId === "template_config_final") {
        await templateCommand.handleConfigFinal(interaction);
        return;
      }

      if (interaction.customId === "template_skip_category") {
        await templateCommand.handleBackToMain(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_continue_category_")) {
        await templateCommand.handleContinueCategory(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_config_weapon_")) {
        await templateCommand.handleBackToMain(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_edit_weapons_")) {
        await templateCommand.handleButton(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_edit_category_info_")) {
        await templateCommand.handleEditCategoryInfo(interaction);
        return;
      }

      if (interaction.customId === "template_back_to_main") {
        await templateCommand.handleBackToMain(interaction);
        return;
      }

      // Botones de navegación de vuelta
      if (interaction.customId.startsWith("back_to_weapons_") || interaction.customId.startsWith("back_to_group_")) {
        console.log('[DEBUG] Events: Redirigiendo back_to navigation a templateCommand.handleButton');
        await templateCommand.handleButton(interaction);
        return;
      }

      // Nuevos botones para el flujo mejorado
      if (interaction.customId.startsWith("template_add_weapon_group_")) {
        await templateCommand.handleButton(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_finish_group_")) {
        await templateCommand.handleButton(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_finish_weapons_")) {
        console.log('[DEBUG] Events: Detected template_finish_weapons_ button click:', interaction.customId);
        await templateCommand.handleButton(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_cancel_group_")) {
        await templateCommand.handleButton(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_back_to_categories_")) {
        await templateCommand.handleButton(interaction);
        return;
      }

      if (interaction.customId === "template_back_to_emoji_categories") {
        await templateCommand.handleBackToMain(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_back_to_emoji_categories_")) {
        await templateCommand.handleBackToMain(interaction);
        return;
      }

      if (interaction.customId === "template_back_to_edit_emoji_categories") {
        await templateCommand.handleBackToMain(interaction);
        return;
      }

      if (interaction.customId.startsWith("edit_")) {
        await templateCommand.handleButtonClick(interaction);
        return;
      }

      // Template edit buttons específicos - usar comando unificado para edit
      if (interaction.customId.startsWith("template_edit_")) {
        console.log('[DEBUG] Events: Redirigiendo template_edit_ a templateCommand.handleButton');
        await templateCommand.handleButton(interaction);
        return;
      }

      // Group buttons para edición de grupos de armas
      if (interaction.customId.startsWith("group_") ||
        interaction.customId.includes("_group_") ||
        interaction.customId.includes("back_to_group_") ||
        interaction.customId.includes("confirm_delete_group_") ||
        interaction.customId.startsWith("delete_weapon_") ||
        interaction.customId.startsWith("modify_units_") ||
        interaction.customId.startsWith("add_url_") ||
        interaction.customId.startsWith("confirm_delete_weapon_") ||
        interaction.customId.startsWith("cancel_delete_weapon_")) {
        console.log('[DEBUG] Events: Redirigiendo group button a templateCommand.handleEditButton');
        await templateCommand.handleEditButton(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_confirm_creation_")) {
        await templateCommand.handleButton(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_cancel_")) {
        await templateCommand.handleButton(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_continue_roles_")) {
        await templateCommand.handleButton(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_back_roles_")) {
        await templateCommand.handleButton(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_quick_create_")) {
        await templateCommand.handleButton(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_force_cancel_")) {
        console.log('[DEBUG] Events: Detected template_force_cancel_ button click:', interaction.customId);
        await templateCommand.handleButton(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_continue_existing_")) {
        console.log('[DEBUG] Events: Detected template_continue_existing_ button click:', interaction.customId);
        await templateCommand.handleButton(interaction);
        return;
      }

      // Template deletion buttons
      if (interaction.customId.startsWith("template_delete_confirm_") || interaction.customId.startsWith("template_delete_cancel_")) {
        await templateCommand.handleButton(interaction);
        return;
      }

      // Template confirmation and cancellation buttons (for template creation)
      if (interaction.customId.startsWith("template_confirm_") || interaction.customId.startsWith("template_cancel_")) {
        console.log('[DEBUG] Events: Detected template confirm/cancel button click:', interaction.customId);
        await templateCommand.handleButton(interaction);
        return;
      }

    }

    if (interaction.isModalSubmit()) {
      // Handle template basic info modal (first modal in template creation)
      if (interaction.customId.startsWith("template_basic_info_")) {
        await templateCommand.handleModalSubmit(interaction);
        return;
      }

      // Group modals para edición de grupos de armas
      if (interaction.customId.includes("add_weapon_modal_") ||
        interaction.customId.includes("edit_weapon_modal_") ||
        interaction.customId.includes("new_group_modal_") ||
        interaction.customId.startsWith("modify_weapon_modal_") ||
        interaction.customId.startsWith("modify_weapon_full_modal_") ||
        interaction.customId.startsWith("modify_units_modal_") ||
        interaction.customId.startsWith("add_url_modal_")) {
        console.log('[DEBUG] Events: Redirigiendo group modal a templateCommand.handleModalSubmit');
        await templateCommand.handleModalSubmit(interaction);
        return;
      }

      if (interaction.customId === "template_new_category_modal") {
        await templateCommand.handleNewCategoryModal(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_weapon_config_modal_")) {
        // Este es para modales de creación de templates, no para edición
        await templateCommand.handleBackToMain(interaction);
        return;
      }

      if (interaction.customId.startsWith("weapon_config_modal_")) {
        // Este es para modales de edición de armas en grupos existentes
        await templateCommand.handleModalSubmit(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_weapon_search_modal_")) {
        await templateCommand.handleBackToMain(interaction);
        return;
      }

      if (interaction.customId === "template_final_config_modal") {
        await templateCommand.handleFinalConfigModal(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_edit_category_info_modal_")) {
        await templateCommand.handleEditCategoryInfoModal(interaction);
        return;
      }

      // Template modals - usar comando unificado
      if (interaction.customId.startsWith("template_")) {
        await templateCommand.handleModalSubmit(interaction);
        return;
      }

      if (interaction.customId.startsWith("template_weapon_config_")) {
        await templateCommand.handleModalSubmit(interaction);
        return;
      }

      if (interaction.customId.startsWith("edit_") && interaction.customId.endsWith("_modal")) {
        await templateCommand.handleModalSubmit(interaction);
        return;
      }
    }

    if (interaction.type === InteractionType.MessageComponent) {
      const { customId, values } = interaction;
      if (customId.startsWith("weapons-")) {
        // Acknowledge immediately to avoid "This interaction failed" due to long processing
        try {
          await interaction.deferUpdate();
        } catch (ackError) {
          console.error('[WARN] No se pudo deferUpdate en interacción de registro:', ackError);
        }

        // Extract templateName and interactionId from customId: weapons-{templateName}-{interactionId}
        // Since templateName can contain dashes, we need to extract the interactionId (last part) first
        const lastDashIndex = customId.lastIndexOf('-');
        const getCustomEmbedId = customId.substring(lastDashIndex + 1);
        const templateName = customId.substring('weapons-'.length, lastDashIndex);

        // Parse the unique value format: weaponId-weaponCategory-index
        const rawValue = values[0];
        const lastHyphen = rawValue.lastIndexOf('-');
        const indexPart = rawValue.substring(lastHyphen + 1);
        const rest = rawValue.substring(0, lastHyphen);
        const firstHyphen = rest.indexOf('-');
        const weaponId = rest.substring(0, firstHyphen);
        const weaponCategoryFromValue = rest.substring(firstHyphen + 1).replace(/_/g, ' '); // Restore spaces from category

        const embedsList = embedsMap[templateName];
        if (!embedsList) {
          console.error(`No se encontró la lista de embeds para ${templateName}`);
          return;
        }
        const currentEmbedEntry = embedsList.find(
          (entry) => entry.id.trim() === getCustomEmbedId
        );
        if (!currentEmbedEntry) {
          console.error(`No se encontró el embed correspondiente para ID: ${getCustomEmbedId}`);
          await interaction.followUp({
            content: "No se encontró el embed correspondiente.",
            ephemeral: true,
          });
          return;
        }

        // Get weapon info from template using weaponId and category
        let weaponCategory = null;
        let emojiSelected = null;
        let weaponName = null;

        try {
          const { getTemplateByName } = require('../services/templateService');
          const template = await getTemplateByName(templateName, interaction.guild.id);

          if (template && template.weapons) {
            for (const [key, weapon] of Object.entries(template.weapons)) {
              if (weapon.data && Array.isArray(weapon.data) && weapon.displayName === weaponCategoryFromValue) {
                const weaponItem = weapon.data.find(item => String(item.id) === String(weaponId));
                if (weaponItem) {
                  weaponCategory = weapon.displayName;
                  emojiSelected = weaponItem.emojiId || weaponItem.emoji; // Usar emojiId si existe, sino emoji como fallback
                  weaponName = weaponItem.name || weapon.displayName;
                  break;
                }
              }
            }
          }
        } catch (templateError) {
          console.error('[ERROR] Error obteniendo datos del template:', templateError);
        }

        if (!weaponCategory || !emojiSelected) {
          await interaction.followUp({
            content: "No se pudo procesar la selección del arma.",
            ephemeral: true,
          });
          return;
        }

        const embed = currentEmbedEntry.embed;
        const newUser = modifyUnitsFromName(embed, weaponCategory);
        if (!newUser) {
          await interaction.followUp({
            content: "No puedes seleccionar más unidades de este arma.",
            ephemeral: true,
          });
          return;
        }
        // Eliminar al usuario de cualquier arma y de secciones especiales antes de volver a inscribirse
        deleteUserIfExistsOnCurrentField(embed, interaction);
        // Asegurar visibilidad permanente de las secciones
        const waitlistFieldName = '🕒 Lista de espera';
        const cannotGoFieldName = '🚫 No puedo ir';
        let waitlistField = embed.data.fields.find(f => f.name === waitlistFieldName);
        let cannotGoField = embed.data.fields.find(f => f.name === cannotGoFieldName);
        if (!waitlistField) {
          waitlistField = { name: waitlistFieldName, value: '—', inline: false };
          embed.data.fields.push(waitlistField);
        }
        if (!cannotGoField) {
          cannotGoField = { name: cannotGoFieldName, value: '—', inline: false };
          embed.data.fields.push(cannotGoField);
        }
        // Remover al usuario de ambas listas si está presente
        if (typeof waitlistField.value === 'string' && waitlistField.value.includes(interaction.user.toString())) {
          const lines = waitlistField.value.split('\n').filter(line => !line.includes(interaction.user.toString()));
          waitlistField.value = lines.length > 0 ? lines.join('\n') : '—';
        }
        if (typeof cannotGoField.value === 'string' && cannotGoField.value.includes(interaction.user.toString())) {
          const lines = cannotGoField.value.split('\n').filter(line => !line.includes(interaction.user.toString()));
          cannotGoField.value = lines.length > 0 ? lines.join('\n') : '—';
        }
        embed.data.fields.forEach((field) => {
          if (field.name.includes(weaponCategory)) {
            // Formatear el emoji correctamente para mostrar en texto
            let formattedEmoji = emojiSelected;
            if (emojiSelected && emojiSelected.match(/^\d+$/)) {
              // Si es solo un ID numérico, formatearlo como emoji personalizado
              formattedEmoji = `<:weapon:${emojiSelected}>`;
            }
            field.value += `\n${formattedEmoji} ${interaction.user}`;
          }
        });

        // Actualizar contador de participantes (solo usuarios con arma)
        try {
          const { updateParticipantsCounter } = require('./embed');
          updateParticipantsCounter(embed);
        } catch (counterErr) {
          console.error('[WARN] No se pudo actualizar el contador de participantes:', counterErr);
        }

        // PRIMERO: Actualizar el embed inmediatamente para respuesta visual rápida
        try {
          await interaction.message.edit({ embeds: [embed] });
        } catch (updateError) {
          console.error('[ERROR] Error actualizando el mensaje del evento:', updateError);
        }

        // SEGUNDO: Actualizar recordatorios (rápido)
        try {
          const { updateReminderParticipants, addInterestedUser } = require('./reminderManager');
          const participants = extractParticipantsFromEmbed(embed);
          updateReminderParticipants(getCustomEmbedId, participants);
          addInterestedUser(getCustomEmbedId, interaction.user.id);
        } catch (reminderError) {
          console.error('[ERROR] Error actualizando participantes del recordatorio:', reminderError);
        }

        // TERCERO: Enviar build en segundo plano (puede tomar tiempo)
        // Usar setImmediate para no bloquear la respuesta visual
        setImmediate(async () => {
          try {
            const { getTemplateByName } = require('../services/templateService');
            const { createBuildEmbed, createNoBuildEmbed } = require('./embed');
            const template = await getTemplateByName(templateName, interaction.guild.id);

            if (template && template.weapons) {
              let weaponUrl = null;
              let weaponEmoji = null;

              // Soportar weapons como objeto (nuevo formato) y array (legacy)
              const weaponGroups = Array.isArray(template.weapons)
                ? template.weapons
                : Object.values(template.weapons);

              // Buscar por id explícito primero
              let foundItem = null;
              for (const weapon of weaponGroups) {
                if (weapon.data && Array.isArray(weapon.data)) {
                  foundItem = weapon.data.find(item => item.id && String(item.id) === String(weaponId));
                  if (foundItem) {
                    break;
                  }
                }
              }

              // Si no hay id (datos legacy), intentar por nombre dentro de la categoría extraída
              if (!foundItem) {
                for (const weapon of weaponGroups) {
                  if (weapon.displayName === weaponCategoryFromValue && weapon.data && Array.isArray(weapon.data)) {
                    foundItem = weapon.data.find(item => item.name && item.name.trim().toLowerCase() === weaponCategoryFromValue.trim().toLowerCase());
                    if (foundItem) break;
                  }
                }
              }

              // Fallback adicional: usar el índice recibido cuando no hay id ni coincidencia por nombre
              if (!foundItem) {
                const idx = parseInt(indexPart);
                if (!isNaN(idx)) {
                  for (const weapon of weaponGroups) {
                    if (weapon.displayName === weaponCategoryFromValue && weapon.data && Array.isArray(weapon.data)) {
                      if (idx >= 0 && idx < weapon.data.length) {
                        foundItem = weapon.data[idx];
                        break;
                      }
                    }
                  }
                }
              }

              if (foundItem) {
                weaponUrl = foundItem.url;
                weaponEmoji = foundItem.emojiId || foundItem.emoji;
              }

              // Enviar build solo si hay URL válida
              if (weaponUrl && weaponUrl.trim() !== '') {
                const buildEmbed = createBuildEmbed(weaponCategory, weaponUrl, weaponEmoji, templateName);
                try {
                  await interaction.user.send({ embeds: [buildEmbed] });
                } catch (dmError) {
                  console.error('Error enviando mensaje privado:', dmError);
                  console.log('[INFO] No se pudo enviar build por DM, usuario probablemente tiene DMs cerrados');
                }
              }
            }
          } catch (error) {
            console.error('Error obteniendo URL del arma:', error);
          }
        });
      }

      // Botón: mover a Lista de espera (libera cupo)
      if (customId.startsWith('raid_waitlist-')) {
        // Acknowledge quickly to avoid interaction failure
        try { await interaction.deferUpdate(); } catch (e) { }
        const lastDashIndex = customId.lastIndexOf('-');
        const getCustomEmbedId = customId.substring(lastDashIndex + 1);
        const templateName = customId.substring('raid_waitlist-'.length, lastDashIndex);

        try {
          // Obtener el embed actual
          const embedsList = embedsMap[templateName];
          const currentEmbedEntry = embedsList?.find((entry) => entry.id.trim() === getCustomEmbedId);
          if (!currentEmbedEntry) return;
          const embed = currentEmbedEntry.embed;

          // Quitar usuario de cualquier arma y decrementar unidades
          deleteUserIfExistsOnCurrentField(embed, interaction);

          // Asegurar campo de Lista de espera
          const waitlistFieldName = '🕒 Lista de espera';
          let waitlistField = embed.data.fields.find(f => f.name === waitlistFieldName);
          if (!waitlistField) {
            waitlistField = { name: waitlistFieldName, value: '', inline: false };
            embed.data.fields.push(waitlistField);
          }
          // Añadir usuario a la lista si no está ya
          if (!waitlistField.value.includes(interaction.user.toString())) {
            waitlistField.value += (waitlistField.value ? '\n' : '') + `${interaction.user}`;
          }

          // Remover del apartado "No puedo ir" si estaba allí
          const cannotGoFieldName = '🚫 No puedo ir';
          const cannotGoField = embed.data.fields.find(f => f.name === cannotGoFieldName);
          if (cannotGoField && typeof cannotGoField.value === 'string' && cannotGoField.value.includes(interaction.user.toString())) {
            const lines = cannotGoField.value.split('\n').filter(line => !line.includes(interaction.user.toString()));
            cannotGoField.value = lines.join('\n');
          }

          // Actualizar contador de participantes y visualmente el mensaje
          try {
            const { updateParticipantsCounter } = require('./embed');
            updateParticipantsCounter(embed);
          } catch (counterErr) {
            console.error('[WARN] No se pudo actualizar el contador (waitlist):', counterErr);
          }
          await interaction.message.edit({ embeds: [embed] });

          // Actualizar recordatorio con los participantes y añadir interesado
          try {
            const { updateReminderParticipants, addInterestedUser } = require('./reminderManager');
            const participants = extractParticipantsFromEmbed(embed);
            updateReminderParticipants(getCustomEmbedId, participants);
            addInterestedUser(getCustomEmbedId, interaction.user.id);
          } catch (remErr) {
            console.error('[ERROR] Actualizando recordatorio (waitlist):', remErr);
          }

          await interaction.followUp({ content: 'Has sido movido a la lista de espera.', ephemeral: true });
        } catch (err) {
          console.error('[ERROR] raid_waitlist handler:', err);
          await interaction.followUp({ content: 'No se pudo mover a la lista de espera.', ephemeral: true });
        }
        return;
      }

      // Botón: marcar No puedo ir (mueve a Lista de espera y libera cupo)
      if (customId.startsWith('raid_cannotgo-')) {
        // Acknowledge quickly to avoid interaction failure
        try { await interaction.deferUpdate(); } catch (e) { }
        const lastDashIndex = customId.lastIndexOf('-');
        const getCustomEmbedId = customId.substring(lastDashIndex + 1);
        const templateName = customId.substring('raid_cannotgo-'.length, lastDashIndex);

        try {
          const embedsList = embedsMap[templateName];
          const currentEmbedEntry = embedsList?.find((entry) => entry.id.trim() === getCustomEmbedId);
          if (!currentEmbedEntry) return;
          const embed = currentEmbedEntry.embed;

          // Quitar usuario de cualquier arma y decrementar unidades
          deleteUserIfExistsOnCurrentField(embed, interaction);

          // Asegurar campo de "No puedo ir" (sección separada)
          const cannotGoFieldName = '🚫 No puedo ir';
          let cannotGoField = embed.data.fields.find(f => f.name === cannotGoFieldName);
          if (!cannotGoField) {
            cannotGoField = { name: cannotGoFieldName, value: '', inline: false };
            embed.data.fields.push(cannotGoField);
          }
          if (!cannotGoField.value.includes(interaction.user.toString())) {
            cannotGoField.value += (cannotGoField.value ? '\n' : '') + `${interaction.user}`;
          }

          // Remover del apartado "Lista de espera" si estaba allí
          const waitlistFieldName = '🕒 Lista de espera';
          const waitlistField = embed.data.fields.find(f => f.name === waitlistFieldName);
          if (waitlistField && typeof waitlistField.value === 'string' && waitlistField.value.includes(interaction.user.toString())) {
            const lines = waitlistField.value.split('\n').filter(line => !line.includes(interaction.user.toString()));
            waitlistField.value = lines.join('\n');
          }

          // Actualizar contador de participantes y visualmente el mensaje
          try {
            const { updateParticipantsCounter } = require('./embed');
            updateParticipantsCounter(embed);
          } catch (counterErr) {
            console.error('[WARN] No se pudo actualizar el contador (cannotgo):', counterErr);
          }
          await interaction.message.edit({ embeds: [embed] });

          // Actualizar recordatorio con los participantes y añadir interesado
          try {
            const { updateReminderParticipants, addInterestedUser } = require('./reminderManager');
            const participants = extractParticipantsFromEmbed(embed);
            updateReminderParticipants(getCustomEmbedId, participants);
            addInterestedUser(getCustomEmbedId, interaction.user.id);
          } catch (remErr) {
            console.error('[ERROR] Actualizando recordatorio (cannotgo):', remErr);
          }

          await interaction.followUp({ content: 'Has marcado que no puedes ir. Se actualizó tu estado.', ephemeral: true });
        } catch (err) {
          console.error('[ERROR] raid_cannotgo handler:', err);
          await interaction.followUp({ content: 'No se pudo actualizar tu estado.', ephemeral: true });
        }
        return;
      }
    }
  });
};

const modifyUnitsFromName = (embed, weaponCategory) => {
  let isValidUser = true;
  embed.data.fields.forEach((field) => {
    const regex = /<:(\w+):\1>\s+(.+?)\s+\((\d+)\/(\d+)\):/;
    if (field.name.includes(weaponCategory)) {
      console.log(weaponCategory);
      const match = field.name.match(regex);
      if (match) {
        const currentUnits = parseInt(match[3]); // Obtiene las unidades actuales
        const totalUnits = parseInt(match[4]); // Obtiene el total de unidades
        console.log(currentUnits, totalUnits);
        if (currentUnits < totalUnits) {
          const newUnits = currentUnits + 1; // Incrementa el número de unidades
          const updatedName = field.name.replace(
            /(\d+)\/(\d+)/, // Captura el formato X/Y
            `${newUnits}/${totalUnits}` // Reemplaza por el nuevo conteo
          );
          field.name = updatedName; // Asigna el nombre actualizado
          console.log(updatedName); // Muestra el nombre actualizado
          isValidUser = true;
        } else {
          isValidUser = false; // No se puede incrementar más allá del total
        }
      }
    }
  });
  return isValidUser; // Devuelve si fue una acción válida
};


const deleteUserIfExistsOnCurrentField = (
  embed,
  interaction
) => {
  embed.data.fields.forEach((field) => {
    const regexUnits = /<:(\w+):\1>\s+(.+?)\s+\((\d+)\/(\d+)\):/;
    if (field.value.includes(interaction.user)) {
      const regex = new RegExp(`\\n<:[^:]+:[0-9]+> ${interaction.user}`, "g");
      if (regex) {
        field.value = field.value.replace(regex, "");
      }
      const match = field.name.match(regexUnits);
      if (match) {
        const currentUnits = parseInt(match[3]);
        const newUnits = currentUnits - 1;
        const updatedName = field.name.replace(
          /(\d+)\/(\d+)/,
          `${newUnits}/${match[4]}`
        );
        field.name = updatedName;
      }
    }
  });
};

/**
 * Extrae todos los participantes de un embed
 * @param {Object} embed - El embed del cual extraer participantes
 * @returns {Array} Lista de participantes únicos
 */
const extractParticipantsFromEmbed = (embed) => {
  const participants = new Set();

  try {
    if (embed && embed.data && embed.data.fields) {
      embed.data.fields.forEach((field) => {
        if (field.value && typeof field.value === 'string') {
          const userMatches = field.value.match(/<@!?(\d+)>/g);
          if (userMatches) {
            userMatches.forEach(match => {
              const userId = match.replace(/<@!?(\d+)>/, '$1');
              participants.add(`<@${userId}>`);
            });
          }
        }
      });
    }

    console.log(`[DEBUG] Participantes extraídos: ${Array.from(participants).length} usuarios`);
    return Array.from(participants);
  } catch (error) {
    console.error('[ERROR] Error extrayendo participantes del embed:', error);
    return [];
  }
};

/**
 * Procesa un mensaje que contiene datos hexadecimales automáticamente
 * @param {Message} message - El mensaje de Discord
 */
async function processHexMessage(message) {
  const DungeonDecoder = require('../services/dungeonDecoder');
  const { colorMap, chestEmojis } = require('../utils/dungeonConfig');
  const { createErrorEmbed } = require('../utils/errorEmbeds');

  try {
    let hexData = message.content;

    hexData = hexData
      .replace(/\`\`\`[\s\S]*?\`\`\`/g, '') // Remover bloques de código
      .replace(/\`[^`]*\`/g, '') // Remover código inline
      .replace(/\s+/g, ' ') // Normalizar espacios
      .trim();

    if (!DungeonDecoder.isValidHexData(hexData)) {
      if (hexData.includes('AVA_TEMPLE')) {
        await message.react('❌');
      }
      return;
    }

    console.log(`[AUTO-DECODE] Procesando ${hexData.length} caracteres de ${message.author.tag}`);
    const bosses = DungeonDecoder.decode(hexData);

    if (bosses.length === 0) {
      await message.react('🔍');
      return;
    }

    await message.react('✅');

    const mainEmbed = new EmbedBuilder()
      .setTitle('🤖 Calabozo Detectado Automáticamente')
      .setDescription(`Se encontraron **${bosses.length}** jefe(s) en tu mensaje`)
      .setColor('#00D166')
      .addFields({
        name: '📊 Resumen de Cofres',
        value: generateChestSummary(bosses),
        inline: false
      }, {
        name: '🗺️ Orden de Jefes',
        value: bosses.map((boss, index) =>
          `**${index + 1}.** ${boss.name} (Capa ${boss.layer})`
        ).join('\n'),
        inline: false
      }, {
        name: '👤 Detectado de',
        value: `${message.author.toString()}`,
        inline: false
      })
      .setFooter({
        text: 'Chuny BOT - Auto Decoder • Hecho con ❤️ por @chuny-dev',
        iconURL: 'https://example.com/image.png'
      })
      .setTimestamp();

    const maxEmbeds = Math.min(bosses.length, 4);
    const bossEmbeds = bosses.slice(0, maxEmbeds).map((boss, index) => {
      const color = colorMap[boss.color] || '#FFFFFF';
      const emoji = chestEmojis[boss.color] || '📦';

      return new EmbedBuilder()
        .setTitle(`${emoji} ${boss.name}`)
        .setDescription(`**Cofre:** ${boss.color}`)
        .setColor(color)
        .addFields(
          {
            name: '🗂️ Posición',
            value: `#${index + 1}`,
            inline: true
          },
          {
            name: '🏗️ Capa',
            value: `Nivel ${boss.layer}`,
            inline: true
          },
          {
            name: '📍 Índice',
            value: `${boss.position}`,
            inline: true
          }
        )
        .setFooter({
          text: `Jefe ${index + 1} de ${bosses.length} • Auto-detectado`,
          iconURL: 'https://example.com/image.png'
        })
        .setTimestamp();
    });

    await message.reply({
      embeds: [mainEmbed, ...bossEmbeds],
      allowedMentions: { repliedUser: false }
    });

    console.log(`[AUTO-DECODE] Respuesta enviada: ${bosses.length} jefes detectados para ${message.author.tag}`);

  } catch (error) {
    console.error('[ERROR] Error en auto-decode:', error);
    await message.react('⚠️');
  }
}

/**
 * Genera un resumen de los tipos de cofres encontrados
 * @param {Array} bosses - Lista de jefes
 * @returns {string} Resumen formateado
 */
function generateChestSummary(bosses) {
  const { chestEmojis } = require('../utils/dungeonConfig');
  const chestCounts = {};

  bosses.forEach(boss => {
    if (boss.color) {
      chestCounts[boss.color] = (chestCounts[boss.color] || 0) + 1;
    }
  });

  const summary = Object.entries(chestCounts)
    .map(([color, count]) => {
      const emoji = chestEmojis[color] || '📦';
      return `${emoji} **${color}**: ${count}`;
    })
    .join('\n');

  return summary || 'Sin información de cofres';
}

module.exports = {
  getEvents,
  extractParticipantsFromEmbed,
};
