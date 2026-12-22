const { ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const {
  getGroupItemsFor,
  getGroupMaxPlayers,
  getWeaponLabel,
  getWeaponUnits,
} = require('../domain/weapon-overrides');
const { buildId } = require('./raid-config-ids');
const { clamp } = require('./raid-config-layout');

const setOptionalValue = (input, value) => {
  const maxLength = Number(input.data?.max_length) || 4000;
  const text = String(value || '').slice(0, maxLength);
  if (text) input.setValue(text);
  return input;
};

const buildRaidBasicsModal = (pendingId, draft) => new ModalBuilder()
  .setCustomId(buildId('mbasic', pendingId))
  .setTitle('Datos del raid')
  .addComponents(
    new ActionRowBuilder().addComponents(setOptionalValue(
      new TextInputBuilder().setCustomId('title').setLabel('Título').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(256),
      draft.title
    )),
    new ActionRowBuilder().addComponents(setOptionalValue(
      new TextInputBuilder().setCustomId('time').setLabel('Hora UTC (HH:MM)').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(5),
      draft.time
    )),
    new ActionRowBuilder().addComponents(setOptionalValue(
      new TextInputBuilder().setCustomId('description').setLabel('Descripción').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(4000),
      draft.description
    )),
    new ActionRowBuilder().addComponents(setOptionalValue(
      new TextInputBuilder().setCustomId('color').setLabel('Color hexadecimal').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(7),
      draft.color
    )),
    new ActionRowBuilder().addComponents(setOptionalValue(
      new TextInputBuilder().setCustomId('image').setLabel('URL de imagen').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(1000),
      draft.image
    ))
  );

const buildRaidSettingsModal = (pendingId, draft) => new ModalBuilder()
  .setCustomId(buildId('msettings', pendingId))
  .setTitle('Avisos y configuración')
  .addComponents(
    new ActionRowBuilder().addComponents(setOptionalValue(
      new TextInputBuilder().setCustomId('reminder').setLabel('Recordatorio: 10m, 1h o vacío').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(10),
      draft.finalReminder
    )),
    new ActionRowBuilder().addComponents(setOptionalValue(
      new TextInputBuilder().setCustomId('looters').setLabel('Máximo de looters (0 desactiva)').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(3),
      String(draft.looters || 0)
    )),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('thread').setLabel('Crear hilo privado: sí o no').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(3)
        .setValue(draft.threadEnabled ? 'sí' : 'no')
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('mass_dm').setLabel('Enviar DM a los roles: sí o no').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(3)
        .setValue(draft.shouldSendMassDm ? 'sí' : 'no')
    )
  );

const buildGroupMaxModal = (template, overrides, pendingId, groupKey) => {
  const group = template.weapons[groupKey];
  const current = getGroupMaxPlayers(template, overrides, groupKey);

  const input = new TextInputBuilder()
    .setCustomId('value')
    .setLabel('Cupo máximo del grupo')
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('Número mayor a 0. Vacío = suma de las armas.')
    .setRequired(false)
    .setMaxLength(4);

  if (current !== null) input.setValue(String(current));

  return new ModalBuilder()
    .setCustomId(buildId('mgmax', pendingId, groupKey))
    .setTitle(clamp(`Cupo: ${group.displayName}`, 45))
    .addComponents(new ActionRowBuilder().addComponents(input));
};

const buildWeaponUnitsModal = (template, overrides, pendingId, groupKey, weaponIndex) => {
  const item = getGroupItemsFor(template, groupKey).find((it) => it.index === Number(weaponIndex));
  const name = getWeaponLabel(item);
  const current = getWeaponUnits(template, overrides, groupKey, weaponIndex);

  const input = new TextInputBuilder()
    .setCustomId('value')
    .setLabel('Cupo de esta arma')
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('Número mayor a 0. 0 la deshabilita.')
    .setRequired(true)
    .setMaxLength(4)
    .setValue(String(current));

  return new ModalBuilder()
    .setCustomId(buildId('mwunits', pendingId, groupKey, weaponIndex))
    .setTitle(clamp(`Cupo: ${name}`, 45))
    .addComponents(new ActionRowBuilder().addComponents(input));
};

module.exports = {
  buildRaidBasicsModal,
  buildRaidSettingsModal,
  buildGroupMaxModal,
  buildWeaponUnitsModal,
};
