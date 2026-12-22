const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');

const {
  getEnabledItems,
  getGroupCapacity,
  getGroupItemsFor,
  getGroupMaxPlayers,
  getWeaponLabel,
  getWeaponUnits,
  isGroupDisabled,
  isGroupVisible,
  isWeaponDisabled,
  getTotalCapacity,
} = require('../../utils/raidWeaponConfig');
const { formatEmoji, toComponentEmoji, applyEmoji } = require('../../utils/emoji');

const PREFIX = 'raidcfg';
const PAGE_SIZE = 25;
const encodePart = (value) => String(value).replace(/%/g, '%25').replace(/-/g, '%2D');
const decodePart = (value) => String(value).replace(/%2D/gi, '-').replace(/%25/gi, '%');

const buildId = (action, pendingId, groupKey, weaponIndex) => {
  const parts = [PREFIX, action, pendingId];
  if (groupKey !== undefined && groupKey !== null) parts.push(encodePart(groupKey));
  if (weaponIndex !== undefined && weaponIndex !== null) parts.push(encodePart(weaponIndex));
  return parts.join('-');
};

const parseId = (customId) => {
  if (typeof customId !== 'string' || !customId.startsWith(`${PREFIX}-`)) return null;
  const [, action, pendingId, groupKey, weaponIndex] = customId.split('-');
  if (!action || !pendingId) return null;
  return {
    action,
    pendingId,
    groupKey: groupKey ? decodePart(groupKey) : null,
    weaponIndex: weaponIndex !== undefined ? parseInt(weaponIndex, 10) : null,
  };
};

const clamp = (text, max) => String(text ?? '').slice(0, max);

const clampPage = (page, total) => {
  const maxPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
  return Math.min(Math.max(0, Number.parseInt(page, 10) || 0), maxPage);
};

const addPager = (components, { action, pendingId, groupKey = null, page, total }) => {
  const pages = Math.ceil(total / PAGE_SIZE);
  if (pages <= 1) return;
  const previousPage = Math.max(0, page - 1);
  const nextPage = Math.min(pages - 1, page + 1);
  const pageId = (target) => groupKey === null
    ? buildId(action, pendingId, String(target))
    : buildId(action, pendingId, groupKey, target);
  components.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(pageId(previousPage))
      .setLabel('Anterior')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('⬅️')
      .setDisabled(page <= 0),
    new ButtonBuilder()
      .setCustomId(buildId('pageinfo', pendingId, groupKey || 'groups', page))
      .setLabel(`${page + 1}/${pages}`)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(true),
    new ButtonBuilder()
      .setCustomId(pageId(nextPage))
      .setLabel('Siguiente')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('➡️')
      .setDisabled(page >= pages - 1)
  ));
};

const FIELD_VALUE_LIMIT = 1024;
const DESCRIPTION_LIMIT = 4096;

const omittedNote = (omitidas) =>
  `_…y ${omitidas} más. Se configuran igual desde el selector de abajo._`;

const splitIntoBlocks = (lines, limite) => {
  const bloques = [[]];
  let largo = 0;
  for (const linea of lines) {
    const texto = clamp(linea, limite);
    const coste = largo === 0 ? texto.length : texto.length + 1;
    if (largo + coste > limite) {
      bloques.push([texto]);
      largo = texto.length;
    } else {
      bloques[bloques.length - 1].push(texto);
      largo += coste;
    }
  }
  return bloques;
};

const packLines = (lines, limite) => {
  const [primero] = splitIntoBlocks(lines, limite);
  return { texto: primero.join('\n'), omitidas: lines.length - primero.length };
};

const addLineFields = (embed, name, lines, vacio, maxBloques = 4) => {
  if (lines.length === 0) {
    embed.addFields({ name, value: vacio, inline: false });
    return;
  }

  const bloques = splitIntoBlocks(lines, FIELD_VALUE_LIMIT);

  bloques.slice(0, maxBloques).forEach((bloque, i) => {
    embed.addFields({ name: i === 0 ? name : '​', value: bloque.join('\n'), inline: false });
  });

  const omitidas = bloques.slice(maxBloques).reduce((suma, bloque) => suma + bloque.length, 0);
  if (omitidas > 0) {
    embed.addFields({ name: '​', value: omittedNote(omitidas), inline: false });
  }
};

const customEmoji = (value) => toComponentEmoji(value);

const renderEmoji = (value) => formatEmoji(value, '•');

const describeGroupStatus = (template, overrides, groupKey) => {
  if (isGroupDisabled(overrides, groupKey)) return '🚫 Deshabilitado';
  const capacity = getGroupCapacity(template, overrides, groupKey);
  if (capacity <= 0) return '🚫 Sin armas habilitadas';

  const total = getGroupItemsFor(template, groupKey).length;
  const enabled = getEnabledItems(template, overrides, groupKey).length;
  const suffix = enabled < total ? ` · ${total - enabled} arma(s) off` : '';
  return `✅ Cupo ${capacity}${suffix}`;
};

const buildOverviewPanel = (template, overrides, pendingId, options = {}) => {
  const groupKeys = Object.keys(template.weapons || {});
  const page = clampPage(options.page, groupKeys.length);

  const lines = [];
  for (const groupKey of groupKeys) {
    const group = template.weapons[groupKey];
    if (!group) continue;
    const capacity = getGroupCapacity(template, overrides, groupKey);
    const disabled = capacity <= 0;
    const icon = disabled ? '🚫' : '✅';
    const enabledItems = getEnabledItems(template, overrides, groupKey);
    const detail = disabled
      ? '_deshabilitado_'
      : enabledItems
        .map((entry) => `${renderEmoji(entry.item.emoji)} ${entry.name} ×${entry.units}`)
        .join(', ');
    const groupEmoji = formatEmoji(group.defaultEmoji);
    const heading = groupEmoji
      ? `${icon} ${groupEmoji} **${group.displayName}**`
      : `${icon} **${group.displayName}**`;
    lines.push(`${heading} — cupo **${capacity}**\n└ ${clamp(detail, 180)}`);
  }

  const totalCapacity = getTotalCapacity(template, overrides);

  const intro =
    'Selecciona un grupo para ajustarlo antes de publicar. Puedes cambiar el cupo del grupo, ' +
    'deshabilitarlo por completo, o ajustar/deshabilitar cada arma por separado.\n\n' +
    '*El cupo del grupo siempre manda sobre el de las armas.*';
  const cabecera = `**Grupos (capacidad total: ${totalCapacity})**`;

  let listado = '_El template no tiene grupos de armas._';
  if (lines.length > 0) {
    const { texto, omitidas } = packLines(lines, DESCRIPTION_LIMIT - intro.length - cabecera.length - 120);
    listado = omitidas > 0 ? `${texto}\n${omittedNote(omitidas)}` : texto;
  }

  const embed = new EmbedBuilder()
    .setTitle('⚙️ Configuración de armas del raid')
    .setColor(totalCapacity > 0 ? 0x00ffff : 0xff5555)
    .setDescription(`${intro}\n\n${cabecera}\n${listado}`);

  if (options.draft) {
    const draft = options.draft;
    embed.addFields(
      {
        name: 'Datos del raid',
        value: [
          `**Título:** ${clamp(draft.title || template.title || 'Sin título', 120)}`,
          `**Hora UTC:** ${draft.time || 'Sin definir'}`,
          `**Color:** ${draft.color || 'Predeterminado'}`,
          `**Imagen:** ${draft.image ? 'Configurada' : 'Sin imagen'}`,
        ].join('\n'),
        inline: true,
      },
      {
        name: 'Avisos y capacidad',
        value: [
          `**Recordatorio:** ${draft.finalReminder || 'Desactivado'}`,
          `**Roles a notificar:** ${(draft.finalNotificationRoles || []).length}`,
          `**Roles para inscribirse:** ${(draft.finalJoinRoles || []).length || 'Cualquiera'}`,
          `**Roles excluidos:** ${(draft.excludedRoleIds || []).length}`,
          `**Visibilidad de sala:** ${draft.voiceVisibilityRoleId ? `<@&${draft.voiceVisibilityRoleId}>` : 'Solo participantes'}`,
          `**Canal de menciones:** ${draft.activityChannelId ? `<#${draft.activityChannelId}>` : 'Canal actual'}`,
          `**Categoría de voz:** ${draft.activityCategoryId ? `<#${draft.activityCategoryId}>` : 'La del canal de menciones'}`,
          `**Looters:** ${draft.looters || 0}`,
          `**Hilo privado:** ${draft.threadEnabled ? 'Sí' : 'No'}`,
        ].join('\n'),
        inline: true,
      }
    );
  }

  if (options.weaponsLocked) {
    embed.addFields({
      name: '🔒 Armas protegidas',
      value: 'Este raid ya tiene inscripciones. Puedes editar sus datos y avisos, pero no cambiar grupos, armas ni cupos.',
      inline: false,
    });
  }

  if (totalCapacity <= 0) {
    embed.addFields({
      name: '⚠️ Atención',
      value: 'No queda ninguna arma habilitada. Habilita al menos una para poder publicar el raid.',
      inline: false,
    });
  }

  const components = [];

  const groupOptions = groupKeys.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((groupKey) => {
    const group = template.weapons[groupKey];
    const option = new StringSelectMenuOptionBuilder()
      .setLabel(clamp(group.displayName || groupKey, 100))
      .setValue(groupKey)
      .setDescription(clamp(describeGroupStatus(template, overrides, groupKey), 100));
    applyEmoji(option, group.defaultEmoji);
    return option;
  });

  if (groupOptions.length > 0 && !options.weaponsLocked) {
    components.push(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(buildId('grp', pendingId))
        .setPlaceholder('Selecciona un grupo de armas para configurarlo')
        .setMinValues(1)
        .setMaxValues(1)
        .addOptions(groupOptions)
    ));
  }

  if (!options.weaponsLocked) {
    addPager(components, { action: 'gpage', pendingId, page, total: groupKeys.length });
  }

  if (options.draft) {
    const maxRoleSelectValues = options.maxRoleSelectValues || 25;
    const joinRoles = (options.draft.finalJoinRoles || []).slice(0, maxRoleSelectValues);

    components.push(new ActionRowBuilder().addComponents(
      new RoleSelectMenuBuilder()
        .setCustomId(buildId('roles', pendingId))
        .setPlaceholder(`Añadir hasta ${maxRoleSelectValues} roles al aviso`)
        .setMinValues(0)
        .setMaxValues(maxRoleSelectValues)
    ));

    components.push(new ActionRowBuilder().addComponents(
      new RoleSelectMenuBuilder()
        .setCustomId(buildId('joinroles', pendingId))
        .setPlaceholder('Roles que pueden inscribirse (vacío = cualquiera)')
        .setMinValues(0)
        .setMaxValues(maxRoleSelectValues)
        .setDefaultRoles(...joinRoles)
    ));

    components.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(buildId('basic', pendingId))
        .setLabel('Editar datos')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('✏️'),
      new ButtonBuilder()
        .setCustomId(buildId('settings', pendingId))
        .setLabel('Editar avisos')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('🔔'),
      new ButtonBuilder()
        .setCustomId(buildId('cancel', pendingId))
        .setLabel('Cancelar')
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`${options.mode === 'edit' ? 'raid_confirm_edit' : 'raid_confirm_create'}-${pendingId}`)
        .setLabel(options.mode === 'edit' ? 'Guardar cambios' : 'Confirmar y publicar raid')
        .setStyle(ButtonStyle.Success)
        .setEmoji('✅')
        .setDisabled(totalCapacity <= 0),
      new ButtonBuilder()
        .setCustomId(buildId('resetall', pendingId))
        .setLabel('Restablecer todo')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('♻️')
        .setDisabled(!!options.weaponsLocked)
    ));
  } else {
    components.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${options.mode === 'edit' ? 'raid_confirm_edit' : 'raid_confirm_create'}-${pendingId}`)
        .setLabel(options.mode === 'edit' ? 'Guardar cambios' : 'Confirmar y publicar raid')
        .setStyle(ButtonStyle.Success)
        .setEmoji('✅')
        .setDisabled(totalCapacity <= 0),
      new ButtonBuilder()
        .setCustomId(buildId('resetall', pendingId))
        .setLabel('Restablecer todo')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('♻️')
        .setDisabled(!!options.weaponsLocked)
    ));
  }

  return { embeds: [embed], components };
};

const buildGroupPanel = (template, overrides, pendingId, groupKey, page = 0, options = {}) => {
  const group = template.weapons[groupKey];
  const groupDisabled = isGroupDisabled(overrides, groupKey);
  const capacity = getGroupCapacity(template, overrides, groupKey);
  const maxPlayers = getGroupMaxPlayers(template, overrides, groupKey);
  const items = getGroupItemsFor(template, groupKey);
  const safePage = clampPage(page, items.length);

  const enabledSum = getEnabledItems(template, overrides, groupKey)
    .reduce((acc, entry) => acc + entry.units, 0);

  const weaponLines = items.map((item) => {
    const index = item.index;
    const name = getWeaponLabel(item);
    const units = getWeaponUnits(template, overrides, groupKey, index);
    const off = isWeaponDisabled(overrides, groupKey, index);
    const icon = off ? '🚫' : '✅';
    const unitsText = off ? '~~×' + units + '~~' : `×${units}`;
    return `${icon} \`#${index}\` ${renderEmoji(item.emoji)} **${name}** ${unitsText}`;
  });

  const notes = [];
  if (!groupDisabled && maxPlayers !== null && enabledSum > maxPlayers) {
    notes.push(
      `⚠️ La suma de cupos de armas es **${enabledSum}**, pero el grupo está limitado a **${maxPlayers}**. ` +
      'Sólo entrarán ' + maxPlayers + ' jugadores en total.'
    );
  }
  if (!groupDisabled && capacity <= 0) {
    notes.push('⚠️ Todas las armas del grupo están deshabilitadas: el grupo no aparecerá en el raid.');
  }

  const embed = new EmbedBuilder()
    .setTitle(`${renderEmoji(group.defaultEmoji)} ${group.displayName}`)
    .setColor(groupDisabled || capacity <= 0 ? 0xff5555 : 0x00ffff)
    .setDescription(
      groupDisabled
        ? '🚫 **Grupo deshabilitado.** No aparecerá en el embed del raid.'
        : 'Ajusta el cupo del grupo o selecciona un arma para configurarla.'
    )
    .addFields(
      {
        name: 'Cupo del grupo',
        value: `**${capacity}** ${maxPlayers === null ? '_(auto: suma de armas)_' : `_(máximo: ${maxPlayers})_`}`,
        inline: true,
      },
      {
        name: 'Suma de armas habilitadas',
        value: `**${enabledSum}**`,
        inline: true,
      }
    );

  addLineFields(embed, `Armas (${items.length})`, weaponLines, '_Sin armas configuradas._');

  if (notes.length > 0) {
    embed.addFields({ name: 'Avisos', value: clamp(notes.join('\n'), 1024), inline: false });
  }

  const components = [];

  const weaponOptions = items.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE).map((item) => {
    const index = item.index;
    const name = getWeaponLabel(item);
    const units = getWeaponUnits(template, overrides, groupKey, index);
    const off = isWeaponDisabled(overrides, groupKey, index);
    const option = new StringSelectMenuOptionBuilder()
      .setLabel(clamp(`${off ? '🚫 ' : ''}${name}`, 100))
      .setValue(String(index))
      .setDescription(clamp(`#${index} · cupo ${units}${off ? ' · deshabilitada' : ''}`, 100));
    applyEmoji(option, item.emoji);
    return option;
  });

  if (weaponOptions.length > 0) {
    components.push(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(buildId('wpn', pendingId, groupKey, safePage > 0 ? safePage : null))
        .setPlaceholder('Selecciona un arma del grupo para configurarla')
        .setMinValues(1)
        .setMaxValues(1)
        .addOptions(weaponOptions)
    ));
  }

  addPager(components, {
    action: 'wpage', pendingId, groupKey, page: safePage, total: items.length,
  });

  components.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(buildId('gmax', pendingId, groupKey))
      .setLabel('Cupo del grupo')
      .setStyle(ButtonStyle.Primary)
      .setEmoji('✏️')
      .setDisabled(groupDisabled),
    new ButtonBuilder()
      .setCustomId(buildId('gtoggle', pendingId, groupKey))
      .setLabel(groupDisabled ? 'Habilitar grupo' : 'Deshabilitar grupo')
      .setStyle(groupDisabled ? ButtonStyle.Success : ButtonStyle.Danger)
      .setEmoji(groupDisabled ? '✅' : '🚫'),
    new ButtonBuilder()
      .setCustomId(buildId('greset', pendingId, groupKey))
      .setLabel('Restablecer grupo')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('♻️')
  ));

  const homePage = clampPage(
    Object.keys(template.weapons || {}).indexOf(groupKey) / PAGE_SIZE,
    Object.keys(template.weapons || {}).length
  );
  components.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(buildId('home', pendingId, homePage > 0 ? String(homePage) : null))
      .setLabel('Volver a los grupos')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('⬅️')
  ));

  return { embeds: [embed], components };
};

const buildWeaponPanel = (template, overrides, pendingId, groupKey, weaponIndex, options = {}) => {
  const group = template.weapons[groupKey];
  const items = getGroupItemsFor(template, groupKey);
  const item = items.find((it) => it.index === Number(weaponIndex));
  const name = getWeaponLabel(item);
  const units = getWeaponUnits(template, overrides, groupKey, weaponIndex);
  const off = isWeaponDisabled(overrides, groupKey, weaponIndex);
  const groupDisabled = isGroupDisabled(overrides, groupKey);
  const capacity = getGroupCapacity(template, overrides, groupKey);

  const sameName = items
    .map((candidate) => ({ candidate, index: candidate.index }))
    .filter(({ candidate }) => getWeaponLabel(candidate) === name);

  const embed = new EmbedBuilder()
    .setTitle(`${renderEmoji(item.emoji)} ${name}`)
    .setColor(off || groupDisabled ? 0xff5555 : 0x00ffff)
    .setDescription(
      `Arma **#${weaponIndex}** del grupo **${group.displayName}**.` +
      (groupDisabled ? '\n\n🚫 El grupo completo está deshabilitado; estos ajustes no tendrán efecto hasta que lo habilites.' : '')
    )
    .addFields(
      { name: 'Estado', value: off ? '🚫 Deshabilitada' : '✅ Habilitada', inline: true },
      { name: 'Cupo del arma', value: `**${units}**`, inline: true },
      { name: 'Cupo del grupo', value: `**${capacity}**`, inline: true }
    );

  if (units > capacity && !off && !groupDisabled) {
    embed.addFields({
      name: '⚠️ Limitada por el grupo',
      value: `El cupo del arma (**${units}**) supera la capacidad del grupo (**${capacity}**). ` +
        `Sólo podrán inscribirse **${capacity}** jugadores.`,
      inline: false,
    });
  }

  if (sameName.length > 1) {
    const detail = sameName
      .map(({ index }) => {
        const entryUnits = getWeaponUnits(template, overrides, groupKey, index);
        const entryOff = isWeaponDisabled(overrides, groupKey, index);
        return `${entryOff ? '🚫' : '✅'} #${index} ×${entryUnits}`;
      })
      .join(' · ');
    const total = sameName
      .filter(({ index }) => !isWeaponDisabled(overrides, groupKey, index))
      .reduce((acc, { index }) => acc + getWeaponUnits(template, overrides, groupKey, index), 0);
    embed.addFields({
      name: 'Entradas repetidas de esta arma',
      value: `${detail}\n**Cupo combinado habilitado: ${Math.min(total, capacity)}**`,
      inline: false,
    });
  }

  const components = [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(buildId('wunits', pendingId, groupKey, weaponIndex))
        .setLabel('Cambiar cupo')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('✏️')
        .setDisabled(off),
      new ButtonBuilder()
        .setCustomId(buildId('wtoggle', pendingId, groupKey, weaponIndex))
        .setLabel(off ? 'Habilitar arma' : 'Deshabilitar arma')
        .setStyle(off ? ButtonStyle.Success : ButtonStyle.Danger)
        .setEmoji(off ? '✅' : '🚫'),
      new ButtonBuilder()
        .setCustomId(buildId('wreset', pendingId, groupKey, weaponIndex))
        .setLabel('Restablecer arma')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('♻️')
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(buildId(
          'gback',
          pendingId,
          groupKey,
          Math.floor(Math.max(0, items.findIndex((entry) => entry.index === Number(weaponIndex))) / PAGE_SIZE) || null
        ))
        .setLabel('Volver al grupo')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('⬅️'),
      new ButtonBuilder()
        .setCustomId(buildId('home', pendingId))
        .setLabel('Volver a los grupos')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('🏠')
    ),
  ];

  return { embeds: [embed], components };
};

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
  PREFIX,
  buildId,
  parseId,
  buildOverviewPanel,
  buildGroupPanel,
  buildWeaponPanel,
  buildRaidBasicsModal,
  buildRaidSettingsModal,
  buildGroupMaxModal,
  buildWeaponUnitsModal,
  isGroupVisible,
};
