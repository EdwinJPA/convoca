const {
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
  isGroupDisabled,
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
} = require('./raid-config-layout');
const { buildId } = require('./raid-config-ids');
const { COLOR, row, button } = require('./raid-config-components');

const describeGroupStatus = (template, overrides, groupKey) => {
  if (isGroupDisabled(overrides, groupKey)) return '🚫 Deshabilitado';
  const capacity = getGroupCapacity(template, overrides, groupKey);
  if (capacity <= 0) return '🚫 Sin armas habilitadas';

  const total = getGroupItemsFor(template, groupKey).length;
  const enabled = getEnabledItems(template, overrides, groupKey).length;
  const suffix = enabled < total ? ` · ${total - enabled} arma(s) off` : '';
  return `✅ Cupo ${capacity}${suffix}`;
};

const INTRO = 'Selecciona un grupo para ajustarlo antes de publicar. Puedes cambiar el cupo del grupo, '
  + 'deshabilitarlo por completo, o ajustar/deshabilitar cada arma por separado.\n\n'
  + '*El cupo del grupo siempre manda sobre el de las armas.*';

const LIST_MARGIN = 120;
const DEFAULT_MAX_ROLES = 25;

const describeGroup = (template, overrides, groupKey) => {
  const group = template.weapons[groupKey];
  const capacity = getGroupCapacity(template, overrides, groupKey);
  const weapons = getEnabledItems(template, overrides, groupKey)
    .map((entry) => `${renderEmoji(entry.item.emoji)} ${entry.name} ×${entry.units}`)
    .join(', ');
  const heading = [capacity > 0 ? '✅' : '🚫', formatEmoji(group.defaultEmoji), `**${group.displayName}**`]
    .filter(Boolean)
    .join(' ');
  return `${heading} — cupo **${capacity}**\n└ ${clamp(capacity > 0 ? weapons : '_deshabilitado_', 180)}`;
};

const buildGroupList = (template, overrides, title) => {
  const lines = Object.keys(template.weapons || {})
    .filter((groupKey) => template.weapons[groupKey])
    .map((groupKey) => describeGroup(template, overrides, groupKey));
  if (lines.length === 0) return '_El template no tiene grupos de armas._';
  const { texto, omitidas } = packLines(lines, DESCRIPTION_LIMIT - INTRO.length - title.length - LIST_MARGIN);
  return omitidas > 0 ? `${texto}\n${omittedNote(omitidas)}` : texto;
};

const formatDetails = (details) => details.map(([label, value]) => `**${label}:** ${value}`).join('\n');
const mentionOr = (prefix, id, fallback) => (id ? `<${prefix}${id}>` : fallback);

const buildBasicsField = (draft, template) => ({
  name: 'Datos del raid',
  value: formatDetails([
    ['Título', clamp(draft.title || template.title || 'Sin título', 120)],
    ['Hora UTC', draft.time || 'Sin definir'],
    ['Color', draft.color || 'Predeterminado'],
    ['Imagen', draft.image ? 'Configurada' : 'Sin imagen'],
  ]),
  inline: true,
});

const buildSettingsField = (draft) => ({
  name: 'Avisos y capacidad',
  value: formatDetails([
    ['Recordatorio', draft.finalReminder || 'Desactivado'],
    ['Roles a notificar', (draft.finalNotificationRoles || []).length],
    ['Roles para inscribirse', (draft.finalJoinRoles || []).length || 'Cualquiera'],
    ['Roles excluidos', (draft.excludedRoleIds || []).length],
    ['Visibilidad de sala', mentionOr('@&', draft.voiceVisibilityRoleId, 'Solo participantes')],
    ['Canal de menciones', mentionOr('#', draft.activityChannelId, 'Canal actual')],
    ['Categoría de voz', mentionOr('#', draft.activityCategoryId, 'La del canal de menciones')],
    ['Looters', draft.looters || 0],
    ['Hilo privado', draft.threadEnabled ? 'Sí' : 'No'],
  ]),
  inline: true,
});

const buildOverviewFields = (template, totalCapacity, { draft, weaponsLocked }) => [
  ...(draft ? [buildBasicsField(draft, template), buildSettingsField(draft)] : []),
  ...(weaponsLocked ? [{
    name: '🔒 Armas protegidas',
    value: 'Este raid ya tiene inscripciones. Puedes editar sus datos y avisos, pero no cambiar grupos, armas ni cupos.',
    inline: false,
  }] : []),
  ...(totalCapacity <= 0 ? [{
    name: '⚠️ Atención',
    value: 'No queda ninguna arma habilitada. Habilita al menos una para poder publicar el raid.',
    inline: false,
  }] : []),
];

const buildOverviewEmbed = (template, overrides, totalCapacity, options) => {
  const title = `**Grupos (capacidad total: ${totalCapacity})**`;
  const fields = buildOverviewFields(template, totalCapacity, options);
  const embed = new EmbedBuilder()
    .setTitle('⚙️ Configuración de armas del raid')
    .setColor(totalCapacity > 0 ? COLOR.enabled : COLOR.disabled)
    .setDescription(`${INTRO}\n\n${title}\n${buildGroupList(template, overrides, title)}`);
  return fields.length > 0 ? embed.addFields(...fields) : embed;
};

const buildGroupOption = (template, overrides, groupKey) => {
  const group = template.weapons[groupKey];
  const option = new StringSelectMenuOptionBuilder()
    .setLabel(clamp(group.displayName || groupKey, 100))
    .setValue(groupKey)
    .setDescription(clamp(describeGroupStatus(template, overrides, groupKey), 100));
  applyEmoji(option, group.defaultEmoji);
  return option;
};

const buildGroupSelector = (template, overrides, pendingId, requestedPage) => {
  const groupKeys = Object.keys(template.weapons || {});
  if (groupKeys.length === 0) return [];
  const page = clampPage(requestedPage, groupKeys.length);
  const options = groupKeys
    .slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
    .map((groupKey) => buildGroupOption(template, overrides, groupKey));
  const components = [row(
    new StringSelectMenuBuilder()
      .setCustomId(buildId('grp', pendingId))
      .setPlaceholder('Selecciona un grupo de armas para configurarlo')
      .setMinValues(1)
      .setMaxValues(1)
      .addOptions(options),
  )];
  addPager(components, { action: 'gpage', pendingId, page, total: groupKeys.length });
  return components;
};

const buildRoleSelectors = (pendingId, draft, maxValues) => [
  row(
    new RoleSelectMenuBuilder()
      .setCustomId(buildId('roles', pendingId))
      .setPlaceholder(`Añadir hasta ${maxValues} roles al aviso`)
      .setMinValues(0)
      .setMaxValues(maxValues),
  ),
  row(
    new RoleSelectMenuBuilder()
      .setCustomId(buildId('joinroles', pendingId))
      .setPlaceholder('Roles que pueden inscribirse (vacío = cualquiera)')
      .setMinValues(0)
      .setMaxValues(maxValues)
      .setDefaultRoles(...(draft.finalJoinRoles || []).slice(0, maxValues)),
  ),
];

const buildDraftButtons = (pendingId) => [
  button({ id: buildId('basic', pendingId), label: 'Editar datos', style: ButtonStyle.Primary, emoji: '✏️' }),
  button({ id: buildId('settings', pendingId), label: 'Editar avisos', style: ButtonStyle.Primary, emoji: '🔔' }),
  button({ id: buildId('cancel', pendingId), label: 'Cancelar', style: ButtonStyle.Danger }),
];

const buildConfirmButtons = (pendingId, totalCapacity, { mode, weaponsLocked }) => {
  const isEdit = mode === 'edit';
  return [
    button({
      id: `${isEdit ? 'raid_confirm_edit' : 'raid_confirm_create'}-${pendingId}`,
      label: isEdit ? 'Guardar cambios' : 'Confirmar y publicar raid',
      style: ButtonStyle.Success,
      emoji: '✅',
      disabled: totalCapacity <= 0,
    }),
    button({
      id: buildId('resetall', pendingId),
      label: 'Restablecer todo',
      emoji: '♻️',
      disabled: Boolean(weaponsLocked),
    }),
  ];
};

const buildOverviewPanel = (template, overrides, pendingId, options = {}) => {
  const { draft, weaponsLocked, page, maxRoleSelectValues = DEFAULT_MAX_ROLES } = options;
  const totalCapacity = getTotalCapacity(template, overrides);
  return {
    embeds: [buildOverviewEmbed(template, overrides, totalCapacity, options)],
    components: [
      ...(weaponsLocked ? [] : buildGroupSelector(template, overrides, pendingId, page)),
      ...(draft ? buildRoleSelectors(pendingId, draft, maxRoleSelectValues) : []),
      row(
        ...(draft ? buildDraftButtons(pendingId) : []),
        ...buildConfirmButtons(pendingId, totalCapacity, options),
      ),
    ],
  };
};

module.exports = { buildOverviewPanel };
