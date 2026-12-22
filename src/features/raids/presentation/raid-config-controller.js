const { MessageFlags } = require('discord.js');
const { parseUTCTime } = require('../../../shared/time');
const { isValidHex } = require('../../../shared/hex-color');
const {
  emptyOverrides,
  ensureGroup,
  ensureWeapon,
  resetGroup,
  toPositiveInt,
} = require('../domain/weapon-overrides');
const { parseId } = require('./raid-config-ids');
const {
  buildGroupMaxModal,
  buildWeaponUnitsModal,
  buildRaidBasicsModal,
  buildRaidSettingsModal,
} = require('./raid-config-modals');
const { pendingRaids } = require('../application/raid-draft-store');
const { overviewFor, groupFor, weaponFor } = require('./raid-draft-panels');
const {
  shouldNotifyRolesByDefault,
  validateReminder,
  isHttpUrl,
  parseYesNo,
} = require('../domain/raid-input');

async function handleWeaponConfigInteraction(interaction) {
  const parsed = parseId(interaction.customId);
  if (!parsed) return;

  const { action, pendingId, groupKey, weaponIndex } = parsed;
  const pending = pendingRaids.get(pendingId);

  if (!pending) {
    const expired = {
      content: '⏰ Esta sesión ha expirado (15 min). Ejecuta el comando de creación o edición nuevamente.',
      embeds: [],
      components: [],
    };
    try {
      if (interaction.isModalSubmit() && !interaction.isFromMessage?.()) {
        await interaction.reply({ ...expired, flags: MessageFlags.Ephemeral });
      } else {
        await interaction.update(expired);
      }
    } catch { }
    return;
  }

  if (pending.user?.id && interaction.user.id !== pending.user.id) {
    try {
      await interaction.reply({
        content: 'Solo quien inició esta creación o edición puede configurar el raid.',
        flags: MessageFlags.Ephemeral,
      });
    } catch { }
    return;
  }

  const { template } = pending;
  const overrides = pending.weaponOverrides;

  const actionsWithoutGroup = new Set(['home', 'gpage', 'basic', 'settings', 'mbasic', 'msettings', 'cancel', 'resetall', 'roles', 'joinroles']);
  const group = !actionsWithoutGroup.has(action) && groupKey ? template.weapons?.[groupKey] : null;
  if (!actionsWithoutGroup.has(action) && groupKey && !group) {
    try {
      await interaction.update(overviewFor(pending, pendingId));
    } catch { }
    return;
  }

  const hasWeapon = weaponIndex !== null && !isNaN(weaponIndex)
    && Array.isArray(group?.data) && !!group.data[weaponIndex];

  const weaponMutationActions = new Set(['gtoggle', 'greset', 'resetall', 'gmax', 'wtoggle', 'wreset', 'wunits', 'mgmax', 'mwunits']);
  if (pending.weaponsLocked && weaponMutationActions.has(action)) {
    await interaction.reply({
      content: '🔒 Este raid ya tiene inscripciones; sus armas y cupos no se pueden cambiar.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  try {
    switch (action) {
      case 'home':
        return await interaction.update(overviewFor(pending, pendingId, groupKey));

      case 'gpage':
        return await interaction.update(overviewFor(pending, pendingId, groupKey));

      case 'grp': {
        const selected = interaction.values?.[0];
        if (!selected || !template.weapons?.[selected]) {
          return await interaction.update(overviewFor(pending, pendingId));
        }
        return await interaction.update(groupFor(pending, pendingId, selected));
      }

      case 'gback':
        return await interaction.update(groupFor(pending, pendingId, groupKey, weaponIndex));

      case 'roles': {
        const selectedRoleIds = [...new Set(interaction.values || [])];
        if (selectedRoleIds.includes(interaction.guild.id)) {
          return await interaction.reply({
            content: '⚠️ `@everyone` no está permitido.',
            flags: MessageFlags.Ephemeral,
          });
        }
        const missing = selectedRoleIds.filter((roleId) => !interaction.guild.roles.cache.has(roleId));
        if (missing.length > 0) {
          return await interaction.reply({
            content: '⚠️ Uno de los roles seleccionados ya no existe. Abre la lista de nuevo.',
            flags: MessageFlags.Ephemeral,
          });
        }

        pending.finalNotificationRoles = [...new Set([
          ...(pending.finalNotificationRoles || []),
          ...selectedRoleIds,
        ])];
        pending.shouldSendMassDm = shouldNotifyRolesByDefault(pending.finalNotificationRoles);
        return await interaction.update(overviewFor(pending, pendingId));
      }

      case 'joinroles': {
        const selectedRoleIds = [...new Set(interaction.values || [])];
        if (selectedRoleIds.includes(interaction.guild.id)) {
          return await interaction.reply({
            content: '⚠️ `@everyone` no puede usarse para restringir las inscripciones.',
            flags: MessageFlags.Ephemeral,
          });
        }
        const missing = selectedRoleIds.filter((roleId) => !interaction.guild.roles.cache.has(roleId));
        if (missing.length > 0) {
          return await interaction.reply({
            content: '⚠️ Uno de los roles seleccionados ya no existe. Abre la lista de nuevo.',
            flags: MessageFlags.Ephemeral,
          });
        }

        pending.finalJoinRoles = selectedRoleIds;
        return await interaction.update(overviewFor(pending, pendingId));
      }

      case 'wpage':
        return await interaction.update(groupFor(pending, pendingId, groupKey, weaponIndex));

      case 'wpn': {
        const selectedIndex = parseInt(interaction.values?.[0], 10);
        if (isNaN(selectedIndex) || !group.data?.[selectedIndex]) {
          return await interaction.update(groupFor(pending, pendingId, groupKey, weaponIndex));
        }
        return await interaction.update(
          weaponFor(pending, pendingId, groupKey, selectedIndex)
        );
      }

      case 'basic':
        return await interaction.showModal(buildRaidBasicsModal(pendingId, pending));

      case 'settings':
        return await interaction.showModal(buildRaidSettingsModal(pendingId, pending));

      case 'cancel':
        pendingRaids.delete(pendingId);
        return await interaction.update({ content: 'Creación/edición cancelada.', embeds: [], components: [] });

      case 'mbasic': {
        const title = interaction.fields.getTextInputValue('title').trim();
        const time = interaction.fields.getTextInputValue('time').trim();
        const description = interaction.fields.getTextInputValue('description').trim();
        const color = interaction.fields.getTextInputValue('color').trim();
        const image = interaction.fields.getTextInputValue('image').trim();

        let eventTimestamp;
        try {
          eventTimestamp = parseUTCTime(time);
          validateReminder(pending.finalReminder, eventTimestamp);
        } catch (error) {
          return await interaction.reply({ content: `⚠️ ${error.message}`, flags: MessageFlags.Ephemeral });
        }
        if (color && !isValidHex(color)) {
          return await interaction.reply({ content: '⚠️ Color inválido. Usa `#FFFFFF`.', flags: MessageFlags.Ephemeral });
        }
        if (!isHttpUrl(image)) {
          return await interaction.reply({ content: '⚠️ La imagen debe usar una URL http o https válida.', flags: MessageFlags.Ephemeral });
        }

        pending.title = title || null;
        pending.time = time;
        pending.eventTimestamp = eventTimestamp;
        pending.description = pending.mode === 'edit' ? description : (description || null);
        pending.color = color || null;
        pending.image = image || null;
        return await interaction.update(overviewFor(pending, pendingId));
      }

      case 'msettings': {
        const reminderInput = interaction.fields.getTextInputValue('reminder').trim();
        const lootersInput = interaction.fields.getTextInputValue('looters').trim();
        const threadEnabled = parseYesNo(interaction.fields.getTextInputValue('thread'));
        const shouldSendMassDm = parseYesNo(interaction.fields.getTextInputValue('mass_dm'));

        if (threadEnabled === null || shouldSendMassDm === null) {
          return await interaction.reply({ content: '⚠️ Responde “sí” o “no” en las opciones de hilo y DM.', flags: MessageFlags.Ephemeral });
        }
        const looters = Number.parseInt(lootersInput, 10);
        if (!/^\d+$/.test(lootersInput) || !Number.isSafeInteger(looters) || looters < 0 || looters > 100) {
          return await interaction.reply({ content: '⚠️ Looters debe ser un entero entre 0 y 100.', flags: MessageFlags.Ephemeral });
        }

        let finalReminder = null;
        try {
          finalReminder = reminderInput && reminderInput !== '0'
            ? validateReminder(reminderInput, pending.eventTimestamp)
            : null;
        } catch (error) {
          return await interaction.reply({ content: `⚠️ ${error.message}`, flags: MessageFlags.Ephemeral });
        }

        if (pending.mode === 'edit' && looters < (pending.currentLooterCount || 0)) {
          return await interaction.reply({
            content: `⚠️ Hay ${pending.currentLooterCount} looters inscritos; el máximo no puede ser menor.`,
            flags: MessageFlags.Ephemeral,
          });
        }

        pending.finalReminder = finalReminder;
        pending.looters = looters;
        pending.threadEnabled = threadEnabled;
        pending.shouldSendMassDm = shouldSendMassDm;
        return await interaction.update(overviewFor(pending, pendingId));
      }

      case 'gtoggle': {
        const entry = ensureGroup(overrides, groupKey);
        entry.disabled = !entry.disabled;
        return await interaction.update(groupFor(pending, pendingId, groupKey));
      }

      case 'greset': {
        resetGroup(overrides, groupKey);
        return await interaction.update(groupFor(pending, pendingId, groupKey));
      }

      case 'resetall': {
        pending.weaponOverrides = emptyOverrides();
        return await interaction.update(
          overviewFor(pending, pendingId)
        );
      }

      case 'gmax':
        return await interaction.showModal(
          buildGroupMaxModal(template, overrides, pendingId, groupKey)
        );

      case 'wtoggle': {
        if (!hasWeapon) {
          return await interaction.update(groupFor(pending, pendingId, groupKey));
        }
        const entry = ensureWeapon(overrides, groupKey, weaponIndex);
        entry.disabled = !entry.disabled;
        return await interaction.update(
          weaponFor(pending, pendingId, groupKey, weaponIndex)
        );
      }

      case 'wreset': {
        if (!hasWeapon) {
          return await interaction.update(groupFor(pending, pendingId, groupKey));
        }
        delete overrides.groups?.[groupKey]?.weapons?.[String(weaponIndex)];
        return await interaction.update(
          weaponFor(pending, pendingId, groupKey, weaponIndex)
        );
      }

      case 'wunits': {
        if (!hasWeapon) {
          return await interaction.update(groupFor(pending, pendingId, groupKey));
        }
        return await interaction.showModal(
          buildWeaponUnitsModal(template, overrides, pendingId, groupKey, weaponIndex)
        );
      }

      case 'mgmax': {
        const raw = interaction.fields.getTextInputValue('value').trim();
        const entry = ensureGroup(overrides, groupKey);

        if (raw === '') {
          entry.maxPlayers = null;
        } else {
          const parsedValue = toPositiveInt(raw);
          if (parsedValue === null) {
            return await interaction.reply({
              content: '⚠️ El cupo del grupo debe ser un número mayor a 0 (o vacío para usar el del template).',
              flags: MessageFlags.Ephemeral,
            });
          }
          entry.maxPlayers = parsedValue;
        }
        return await interaction.update(groupFor(pending, pendingId, groupKey));
      }

      case 'mwunits': {
        if (!hasWeapon) {
          return await interaction.update(groupFor(pending, pendingId, groupKey));
        }
        const raw = interaction.fields.getTextInputValue('value').trim();
        const entry = ensureWeapon(overrides, groupKey, weaponIndex);

        if (raw === '0') {
          entry.disabled = true;
          entry.units = null;
        } else {
          const parsedValue = toPositiveInt(raw);
          if (parsedValue === null) {
            return await interaction.reply({
              content: '⚠️ El cupo del arma debe ser un número mayor o igual a 0 (0 la deshabilita).',
              flags: MessageFlags.Ephemeral,
            });
          }
          entry.units = parsedValue;
          entry.disabled = false;
        }
        return await interaction.update(
          weaponFor(pending, pendingId, groupKey, weaponIndex)
        );
      }

      default:
        console.warn('[WARN] handleWeaponConfigInteraction: acción no reconocida:', action);
        return await interaction.update(overviewFor(pending, pendingId));
    }
  } catch (error) {
    console.error('[ERROR] handleWeaponConfigInteraction:', error);
    try {
      if (!interaction.replied && !interaction.deferred) {
        await interaction.reply({
          content: 'No se pudo aplicar el cambio de configuración. Inténtalo de nuevo.',
          flags: MessageFlags.Ephemeral,
        });
      }
    } catch { }
  }
}

module.exports = { handleWeaponConfigInteraction };
