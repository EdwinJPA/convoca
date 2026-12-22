const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} = require('discord.js');
const {
  getEnabledItems,
  getGroupCapacity,
  getGroupItemsFor,
  getGroupMaxPlayers,
  getWeaponLabel,
  getWeaponUnits,
  isGroupDisabled,
  isWeaponDisabled,
  getTotalCapacity,
} = require('../domain/weapon-overrides');
const { formatEmoji, applyEmoji } = require('../../../shared/discord/emoji');
const {
  clampPage,
  renderEmoji,
  clamp,
  packLines,
  DESCRIPTION_LIMIT,
  omittedNote,
  PAGE_SIZE,
  addPager,
  addLineFields,
} = require('./raid-config-layout');
const { buildId } = require('./raid-config-ids');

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

const buildGroupPanel = (template, overrides, pendingId, groupKey, page = 0) => {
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

const buildWeaponPanel = (template, overrides, pendingId, groupKey, weaponIndex) => {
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

module.exports = { buildOverviewPanel, buildGroupPanel, buildWeaponPanel };
