const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  EmbedBuilder,
  ModalBuilder,
  PermissionFlagsBits,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  escapeMarkdown,
} = require('discord.js');
const registration = require('../application/registration-service');
const { cid } = require('./registration-setup-ids');

const row = (...components) => new ActionRowBuilder().addComponents(...components);

const safeName = (value, max = 100) => escapeMarkdown(String(value || '')).slice(0, max) || 'Sin nombre';

const RULES_PER_EMBED = 8;
const COMPACT_THRESHOLD = 4;
const MAX_CONTENT_LENGTH = 1500;
const COLOR = Object.freeze({ primary: 0x5865f2, neutral: 0x2b2d31, success: 0x57f287, danger: 0xed4245 });
const REGIONS = ['americas', 'europe', 'asia'];
const REQUIRED_PERMISSIONS = [
  ['Gestionar roles', PermissionFlagsBits.ManageRoles],
  ['Gestionar apodos', PermissionFlagsBits.ManageNicknames],
  ['Expulsar miembros', PermissionFlagsBits.KickMembers],
];

const mentionRole = (roleId) => `<@&${roleId}>`;
const mentionRoles = (roleIds) => roleIds.map(mentionRole).join(', ') || 'Ninguno';

const createButton = ({ userId, guild }) => ({ label, action, entityId, style = ButtonStyle.Secondary, disabled = false }) => (
  new ButtonBuilder()
    .setCustomId(cid(action, userId, guild.id, entityId))
    .setLabel(label)
    .setStyle(style)
    .setDisabled(disabled)
);

const describeRule = (rule, compact) => {
  const [primaryRoleId, ...additional] = registration.ruleRoles(rule);
  const summary = compact && additional.length > 0 ? `${additional.length} configurados` : mentionRoles(additional);
  return {
    name: safeName(rule.entityName, compact ? 70 : 100),
    value: [
      `Rol: ${primaryRoleId ? mentionRole(primaryRoleId) : 'Sin rol'}`,
      `Tag: \`${registration.ruleTag(rule)}\``,
      `Roles adicionales: ${summary}`,
    ].join('\n'),
  };
};

const buildSummaryEmbed = ({ config, rules, guild }) => {
  const bot = guild.members.me;
  const permissions = REQUIRED_PERMISSIONS
    .map(([label, flag]) => `${bot?.permissions?.has(flag) ? '✅' : '❌'} ${label}`)
    .join(' · ');
  const embed = new EmbedBuilder()
    .setTitle('🛡️ Configuración de registro Albion')
    .setColor(COLOR.primary)
    .setDescription('Cada gremio tiene un rol principal, etiqueta y hasta 24 roles adicionales. El bot confirma las salidas por la API de Albion y retira los roles a quien deja su gremio de registro. La expulsión del servidor es opcional.')
    .addFields(
      { name: 'Servidor Albion', value: config?.region || 'Sin configurar', inline: true },
      { name: 'Auditoría', value: config?.auditChannelId ? `<#${config.auditChannelId}>` : 'Sin configurar', inline: true },
      { name: 'Al salir del gremio', value: config?.kickOnDeparture ? 'Retirar roles y expulsar' : 'Retirar roles', inline: true },
      { name: 'Permisos del bot', value: permissions },
    );
  return rules.length > 0
    ? embed
    : embed.addFields({ name: 'Gremios', value: 'Aún no hay gremios configurados.' });
};

const buildRuleEmbeds = ({ rules }) => {
  const compact = rules.length > COMPACT_THRESHOLD;
  const embeds = [];
  for (let offset = 0; offset < rules.length; offset += RULES_PER_EMBED) {
    const page = rules.slice(offset, offset + RULES_PER_EMBED);
    embeds.push(new EmbedBuilder()
      .setTitle(`⚔️ Gremios configurados ${offset + 1}–${offset + page.length} de ${rules.length}`)
      .setColor(COLOR.neutral)
      .addFields(...page.map((rule) => describeRule(rule, compact))));
  }
  return embeds;
};

const buildStatusEmbeds = (state) => [buildSummaryEmbed(state), ...buildRuleEmbeds(state)];

const createNotice = (title, description, color) => new EmbedBuilder()
  .setTitle(title)
  .setDescription(description)
  .setColor(color);

const buildSearchScreen = (state) => ({
  embeds: [createNotice(
    '🔎 Buscando gremio en Albion',
    `Buscando **${safeName(state.query?.name)}** y verificando su ficha en la API de Albion.\nCuando termine, selecciona al menos un rol para guardar el gremio.`,
    COLOR.primary,
  )],
  components: [row(createButton(state)({ label: 'Cancelar', action: 'home' }))],
});

const buildErrorScreen = (state) => {
  const button = createButton(state);
  const back = button({ label: 'Volver', action: 'home' });
  if (state.savedGuild) {
    return {
      embeds: [createNotice('✅ Gremio guardado', 'Pulsa Volver para actualizar la configuración.', COLOR.danger)],
      components: [row(back)],
    };
  }
  return {
    embeds: [createNotice(
      '❌ No se pudo añadir el gremio',
      'Pulsa Reintentar para abrir el formulario de nuevo o Volver para regresar a la configuración.',
      COLOR.danger,
    )],
    components: [row(button({ label: 'Reintentar', action: 'add', style: ButtonStyle.Primary }), back)],
  };
};

const buildPendingScreen = (state) => {
  const { candidate, guild, userId } = state;
  return {
    embeds: [createNotice(
      `✅ Gremio encontrado: ${safeName(candidate.entity.name)}`,
      `Tag: \`${candidate.tag}\`. Selecciona entre 1 y 25 roles para asignar a los miembros.\nSe guardarán un rol principal y hasta 24 adicionales. El gremio se registra al seleccionar los roles.`,
      COLOR.success,
    )],
    components: [
      row(new RoleSelectMenuBuilder()
        .setCustomId(cid('create-role', userId, guild.id))
        .setPlaceholder('Roles del gremio (mínimo 1, máximo 25)')
        .setMinValues(1)
        .setMaxValues(25)),
      row(createButton(state)({ label: 'Cancelar', action: 'home' })),
    ],
  };
};

const createRoleSelector = ({ userId, guild }, { action, entityId, placeholder, maxValues, selected }) => {
  const selector = new RoleSelectMenuBuilder()
    .setCustomId(cid(action, userId, guild.id, entityId))
    .setPlaceholder(placeholder)
    .setMinValues(1)
    .setMaxValues(maxValues);
  return selected.length > 0 ? selector.setDefaultRoles(...selected) : selector;
};

const buildDetailScreen = (state, rule) => {
  const button = createButton(state);
  const { entityId } = rule;
  const roles = registration.ruleRoles(rule);
  return {
    embeds: [...buildStatusEmbeds(state), createNotice(
      `✏️ ${safeName(rule.entityName)}`,
      'Cambia el rol principal, los roles adicionales o la etiqueta. Los cambios se guardan al seleccionar.',
      COLOR.success,
    ).addFields({ name: 'Roles adicionales', value: mentionRoles(roles.slice(1)) })],
    components: [
      row(createRoleSelector(state, {
        action: 'primary', entityId, placeholder: 'Rol principal', maxValues: 1, selected: roles.slice(0, 1),
      })),
      row(createRoleSelector(state, {
        action: 'additional', entityId, placeholder: 'Roles adicionales (hasta 24)', maxValues: 24, selected: roles.slice(1),
      })),
      row(
        button({ label: 'Editar tag', action: 'tag', entityId }),
        button({ label: 'Quitar adicionales', action: 'clear-extra', entityId }),
        button({ label: 'Eliminar gremio', action: 'remove', entityId, style: ButtonStyle.Danger }),
        button({ label: 'Volver', action: 'home' }),
      ),
    ],
  };
};

const buildConfirmScreen = (state, { entityId, entityName }) => {
  const button = createButton(state);
  return {
    embeds: [...buildStatusEmbeds(state), createNotice(
      '⚠️ Eliminar gremio',
      `Se eliminará **${safeName(entityName)}**. Los roles se retirarán en la próxima verificación confirmada.`,
      COLOR.danger,
    )],
    components: [row(
      button({ label: 'Sí, eliminar', action: 'remove-confirm', entityId, style: ButtonStyle.Danger }),
      button({ label: 'Cancelar', action: 'detail', entityId }),
    )],
  };
};

const buildRegionSelector = ({ config, guild, userId }) => new StringSelectMenuBuilder()
  .setCustomId(cid('region', userId, guild.id))
  .setPlaceholder('Servidor de Albion')
  .addOptions(REGIONS.map((region) => ({
    label: region[0].toUpperCase() + region.slice(1),
    value: region,
    default: config?.region === region,
  })));

const buildAuditSelector = ({ config, guild, userId }) => {
  const selector = new ChannelSelectMenuBuilder()
    .setCustomId(cid('audit', userId, guild.id))
    .setPlaceholder('Canal de auditoría')
    .setChannelTypes(ChannelType.GuildText)
    .setMinValues(1)
    .setMaxValues(1);
  return config?.auditChannelId ? selector.setDefaultChannels(config.auditChannelId) : selector;
};

const buildRuleSelector = ({ rules, guild, userId }) => new StringSelectMenuBuilder()
  .setCustomId(cid('select', userId, guild.id))
  .setPlaceholder('Editar un gremio')
  .addOptions(rules.map((rule) => ({
    label: rule.entityName.slice(0, 100),
    description: `Tag: ${registration.ruleTag(rule)}`,
    value: rule.entityId,
  })));

const buildHomeScreen = (state) => {
  const { config, rules } = state;
  const button = createButton(state);
  return {
    embeds: buildStatusEmbeds(state),
    components: [
      row(buildRegionSelector(state)),
      row(buildAuditSelector(state)),
      ...(rules.length > 0 ? [row(buildRuleSelector(state))] : []),
      row(
        button({
          label: 'Añadir gremio',
          action: 'add',
          style: ButtonStyle.Primary,
          disabled: !config?.enabled || rules.length >= registration.MAX_RULES,
        }),
        button({ label: 'Desvincular usuario', action: 'unlink' }),
        button({
          label: config?.kickOnDeparture ? 'No expulsar al salir' : 'Expulsar al salir',
          action: 'toggle-kick',
          style: config?.kickOnDeparture ? ButtonStyle.Secondary : ButtonStyle.Danger,
          disabled: !config?.enabled,
        }),
        button({ label: 'Actualizar', action: 'home' }),
      ),
    ],
  };
};

const RULE_SCREENS = { detail: buildDetailScreen, confirm: buildConfirmScreen };

const buildScreen = (state) => {
  const { screen, candidate, entityId, rules } = state;
  if (screen === 'search') return buildSearchScreen(state);
  if (screen === 'error') return buildErrorScreen(state);
  if (screen === 'pending' && candidate) return buildPendingScreen(state);
  const rule = rules.find((item) => item.entityId === entityId);
  const buildRuleScreen = RULE_SCREENS[screen];
  return rule && buildRuleScreen ? buildRuleScreen(state, rule) : buildHomeScreen(state);
};

const render = ({ screen = 'home', notice = '', errorMessage = '', ...state }) => {
  const errorIcon = state.savedGuild ? '⚠️' : '❌';
  const content = errorMessage ? `${errorIcon} ${errorMessage}` : notice;
  return {
    content: content.slice(0, MAX_CONTENT_LENGTH),
    ...buildScreen({ ...state, screen }),
    allowedMentions: { parse: [] },
  };
};

const modal = (customId, title, fields) => {
  const builder = new ModalBuilder().setCustomId(customId).setTitle(title);
  for (const field of fields) {
    const input = new TextInputBuilder().setCustomId(field.id).setLabel(field.label).setStyle(TextInputStyle.Short)
      .setMinLength(field.min || 1).setMaxLength(field.max || 100).setRequired(true);
    if (field.value) input.setValue(field.value);
    builder.addComponents(row(input));
  }
  return builder;
};

module.exports = { render, modal, safeName };
