const {
  EmbedBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder, escapeMarkdown,
} = require('discord.js');
const economy = require('../application/economy-service');
const contexts = require('../application/economy-context-service');
const { hasConfiguredEconomyRole } = require('../application/economy-role-service');
const { UserError, isUserError } = require('../../../shared/user-error');
const { formatNumber, pluralize } = require('../../../shared/format');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('economy');

const contextOption = (option) => option.setName('contexto')
  .setDescription('Categoría a la que pertenece la deuda')
  .setRequired(true).setAutocomplete(true);
const userOption = (option) => option.setName('usuario')
  .setDescription('Miembro cuya deuda se consulta o modifica')
  .setRequired(true);
const amountOption = (option) => option.setName('cantidad')
  .setDescription('Cantidad entera positiva')
  .setRequired(true).setMinValue(1);
const reasonOption = (option) => option.setName('motivo')
  .setDescription('Motivo que quedará en el historial y el canal de auditoría')
  .setRequired(true).setMaxLength(300);

const data = new SlashCommandBuilder()
  .setName('balance')
  .setDescription('Gestiona deudas por categoría y consulta movimientos')
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((sub) => sub.setName('crear-contexto')
    .setDescription('Crea una categoría de deuda, como Avalonianas o Gremio')
    .addStringOption((option) => option.setName('nombre')
      .setDescription('Nombre del nuevo contexto').setRequired(true).setMaxLength(60)))
  .addSubcommand((sub) => sub.setName('contextos')
    .setDescription('Lista las categorías del servidor y su deuda total'))
  .addSubcommand((sub) => sub.setName('eliminar-contexto')
    .setDescription('Elimina una categoría con todas sus deudas e historial')
    .addStringOption(contextOption)
    .addBooleanOption((option) => option.setName('confirmar')
      .setDescription('Confirma la eliminación definitiva de la categoría, sus deudas e historial')
      .setRequired(true)))
  .addSubcommand((sub) => sub.setName('ver')
    .setDescription('Consulta la deuda de un miembro')
    .addStringOption(contextOption).addUserOption(userOption))
  .addSubcommand((sub) => sub.setName('agregar')
    .setDescription('Aumenta la deuda y registra el movimiento')
    .addStringOption(contextOption).addUserOption(userOption)
    .addIntegerOption(amountOption).addStringOption(reasonOption))
  .addSubcommand((sub) => sub.setName('quitar')
    .setDescription('Reduce la deuda sin permitir importes negativos')
    .addStringOption(contextOption).addUserOption(userOption)
    .addIntegerOption(amountOption).addStringOption(reasonOption))
  .addSubcommand((sub) => sub.setName('reiniciar')
    .setDescription('Deja la deuda en cero y registra el movimiento')
    .addStringOption(contextOption).addUserOption(userOption))
  .addSubcommand((sub) => sub.setName('historial')
    .setDescription('Muestra los últimos movimientos de un miembro')
    .addStringOption(contextOption).addUserOption(userOption))
  .addSubcommand((sub) => sub.setName('ranking')
    .setDescription('Muestra las mayores deudas de la categoría')
    .addStringOption(contextOption)
    .addIntegerOption((option) => option.setName('cantidad')
      .setDescription('Máximo de personas a mostrar (1 a 100; por defecto 10)')
      .setMinValue(1).setMaxValue(100)))
  .addSubcommand((sub) => sub.setName('pendientes')
    .setDescription('Muestra cuántas personas tienen saldo, el total a pagar y el listado por contexto')
    .addStringOption(contextOption)
    .addIntegerOption((option) => option.setName('pagina')
      .setDescription('Página del listado de personas con saldo (20 por página)')
      .setMinValue(1)));

const reply = (interaction, content) => interaction.editReply({ content, allowedMentions: { parse: [] } });
const safeText = (value) => escapeMarkdown(String(value || '').replace(/\s+/g, ' '));

const MOVEMENTS = {
  add: { audit: 'Aumento', history: '➕ Aumento de deuda', color: 0x57f287 },
  remove: { audit: 'Reducción', history: '➖ Reducción de deuda', color: 0xfee75c },
  reset: { audit: 'Reinicio', history: '🔄 Reinicio de deuda', color: 0xed4245 },
};
const AUDIT_PERMISSIONS = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
];
const RANKING_PAGE_SIZE = 20;
const MAX_CONTEXT_LIST_LENGTH = 1750;

const publishAudit = async (channel, embed) => {
  try {
    await channel.send({ embeds: [embed.setTimestamp()], allowedMentions: { parse: [] } });
    return true;
  } catch (error) {
    logger.error('No se pudo publicar en la auditoría de balance:', error);
    return false;
  }
};

const buildMovementEmbed = (interaction, { context, type, userId, amount, previousBalance, newBalance, reason }) => (
  new EmbedBuilder()
    .setTitle(`💰 ${MOVEMENTS[type].audit} de deuda`)
    .setColor(MOVEMENTS[type].color)
    .addFields(
      { name: 'Canal de origen', value: interaction.channelId ? `<#${interaction.channelId}>` : 'No disponible', inline: true },
      { name: 'Contexto', value: safeText(context.name), inline: true },
      { name: 'Usuario', value: `<@${userId}>`, inline: true },
      { name: 'Responsable', value: `<@${interaction.user.id}>`, inline: true },
      { name: 'Cantidad', value: formatNumber(amount), inline: true },
      { name: 'Deuda anterior', value: formatNumber(previousBalance), inline: true },
      { name: 'Deuda actual', value: formatNumber(newBalance), inline: true },
      { name: 'Motivo', value: safeText(reason) },
    )
);

const requireAuditChannel = async ({ guild, guildId }) => {
  const channelId = await economy.getLogChannel(guildId);
  if (!channelId) throw new UserError('Configura el canal de auditoría en `/setup` antes de modificar balances.');
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.send) {
    throw new UserError('El canal de auditoría configurado ya no está disponible. Actualízalo en `/setup`.');
  }
  const permissions = channel.permissionsFor?.(guild.members.me);
  if (permissions && !permissions.has(AUDIT_PERMISSIONS)) {
    throw new UserError('El bot necesita permiso para ver, escribir e insertar enlaces en el canal de auditoría.');
  }
  return channel;
};

const getTargetId = ({ options }) => options.getUser('usuario', true).id;

const formatPeople = (people, offset) => people
  .map(({ userId, balance }, index) => `${offset + index + 1}. <@${userId}> — ${formatNumber(balance)}`)
  .join('\n');

const createContext = async (interaction) => {
  const context = await contexts.createContext({
    guildId: interaction.guildId,
    name: interaction.options.getString('nombre', true),
    createdBy: interaction.user.id,
  });
  return reply(interaction, `✅ Contexto **${safeText(context.name)}** creado. Ya puedes usarlo en los comandos de balance.`);
};

const listContexts = async (interaction) => {
  const available = await contexts.listContexts(interaction.guildId);
  if (available.length === 0) {
    return reply(interaction, 'Aún no hay contextos. Usa `/balance crear-contexto` para crear uno.');
  }
  const totals = await economy.getTotalsByContext(interaction.guildId, available.map(({ slug }) => slug));
  let content = `**Contextos de balance del servidor (${available.length})**`;
  let shown = 0;
  for (const { name, slug } of available) {
    const line = `\n• ${safeText(name)} — Deuda: **${formatNumber(totals.get(slug)?.totalDebt ?? 0)}**`;
    if (content.length + line.length > MAX_CONTEXT_LIST_LENGTH) break;
    content += line;
    shown += 1;
  }
  const omitted = available.length - shown;
  return reply(interaction, omitted > 0 ? `${content}\n… y ${omitted} más.` : content);
};

const showPending = async (interaction, context) => {
  const { totalDebt, personCount, people, page, pageCount, offset } = await economy.getPendingBalances(
    interaction.guildId,
    context.slug,
    interaction.options.getInteger('pagina') ?? 1,
  );
  const summary = `**Pagos pendientes · ${safeText(context.name)}**\nPersonas con saldo: **${formatNumber(personCount)}**\nTotal a pagar: **${formatNumber(totalDebt)}**`;
  if (!personCount) {
    return reply(interaction, `${summary}\n\nNo hay personas con saldo pendiente en este contexto.`);
  }
  const hint = pageCount > 1
    ? ' Usa la opción `pagina` de `/balance pendientes` para recorrer el listado completo.'
    : '';
  return reply(interaction, `${summary}\n\n${formatPeople(people, offset)}\n\nPágina **${page}/${pageCount}**.${hint}`);
};

const showRanking = async (interaction, context) => {
  const quantity = interaction.options.getInteger('cantidad') ?? 10;
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100) {
    throw new UserError('La cantidad de personas debe ser un entero entre 1 y 100.');
  }
  const leaders = await economy.getLeaderboard(interaction.guildId, context.slug, quantity);
  if (leaders.length === 0) {
    return reply(interaction, `Todavía no hay deudas pendientes en **${safeText(context.name)}**.`);
  }
  for (let offset = 0; offset < leaders.length; offset += RANKING_PAGE_SIZE) {
    const page = leaders.slice(offset, offset + RANKING_PAGE_SIZE);
    const content = `**Mayores deudas · ${safeText(context.name)}**\nPersonas: ${offset + 1}–${offset + page.length} de ${leaders.length}\n${formatPeople(page, offset)}`;
    if (offset === 0) await reply(interaction, content);
    else await interaction.followUp({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  }
  return undefined;
};

const showBalance = async (interaction, context) => {
  const userId = getTargetId(interaction);
  const amount = await economy.getBalance(interaction.guildId, context.slug, userId);
  return reply(interaction, `**${safeText(context.name)}** · <@${userId}>: **${formatNumber(amount)}** de deuda`);
};

const showHistory = async (interaction, context) => {
  const userId = getTargetId(interaction);
  const movements = await economy.getTransactions(interaction.guildId, context.slug, userId, 10);
  if (movements.length === 0) {
    return reply(interaction, `No hay movimientos de <@${userId}> en **${safeText(context.name)}**.`);
  }
  const embed = new EmbedBuilder()
    .setTitle(`Movimientos de deuda · ${context.name}`)
    .setDescription(`Usuario: <@${userId}>`)
    .setColor(0x5865f2)
    .addFields(...movements.map(({ type, amount, createdAt, executorId, description }) => ({
      name: `${MOVEMENTS[type]?.history || '•'} ${formatNumber(amount)} · <t:${Math.floor(createdAt.getTime() / 1000)}:f>`,
      value: [`Por <@${executorId}>`, safeText(description).slice(0, 200)].filter(Boolean).join(' · '),
    })));
  return interaction.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
};

const deleteContext = async (interaction, context) => {
  const name = safeText(context.name);
  if (interaction.options.getBoolean('confirmar', true) !== true) {
    return reply(interaction, `No se eliminó **${name}**. Usa \`confirmar:true\` para borrar la categoría, todas sus deudas e historial.`);
  }
  const auditChannel = await requireAuditChannel(interaction);
  const { balancesDeleted, transactionsDeleted } = await economy.deleteContext({
    guildId: interaction.guildId,
    contextId: context.slug,
  });
  const published = await publishAudit(auditChannel, new EmbedBuilder()
    .setTitle('🗑️ Contexto de balance eliminado')
    .setColor(0xed4245)
    .addFields(
      { name: 'Contexto', value: name },
      { name: 'Responsable', value: `<@${interaction.user.id}>` },
      { name: 'Registros de deuda eliminados', value: formatNumber(balancesDeleted), inline: true },
      { name: 'Movimientos eliminados', value: formatNumber(transactionsDeleted), inline: true },
    ));
  const warning = published ? '' : ' ⚠️ La eliminación se completó, pero no se pudo publicar en el canal de auditoría.';
  return reply(interaction, `✅ Contexto **${name}** eliminado: **${pluralize(balancesDeleted, 'registro', 'registros')}** de deuda y **${pluralize(transactionsDeleted, 'movimiento', 'movimientos')}**.${warning}`);
};

const readReason = ({ options }) => {
  const reason = options.getString('motivo', true).trim();
  if (!reason) throw new UserError('Escribe un motivo para el movimiento.');
  return reason;
};

const applyChange = async ({ options }, type, account) => {
  const amount = options.getInteger('cantidad', true);
  const reason = readReason({ options });
  const change = type === 'add' ? economy.addMoney : economy.removeMoney;
  const { previousBalance, newBalance } = await change({ ...account, amount, description: reason });
  return { amount, reason, previousBalance, newBalance };
};

const applyReset = async (account) => {
  const { previousBalance } = await economy.resetBalance(account);
  return { amount: previousBalance, reason: 'Reinicio de deuda', previousBalance, newBalance: 0 };
};

const moveBalance = (type) => async (interaction, context) => {
  const userId = getTargetId(interaction);
  const auditChannel = await requireAuditChannel(interaction);
  const account = {
    guildId: interaction.guildId,
    contextId: context.slug,
    userId,
    executorId: interaction.user.id,
  };
  const movement = type === 'reset' ? await applyReset(account) : await applyChange(interaction, type, account);
  const published = await publishAudit(
    auditChannel,
    buildMovementEmbed(interaction, { context, type, userId, ...movement }),
  );
  const warning = published ? '' : ' ⚠️ El movimiento se guardó, pero no se pudo publicar en el canal de auditoría.';
  return reply(interaction, `✅ **${safeText(context.name)}** · <@${userId}> · Deuda: ${formatNumber(movement.previousBalance)} → **${formatNumber(movement.newBalance)}**.${warning}`);
};

const GUILD_ACTIONS = { 'crear-contexto': createContext, contextos: listContexts };
const CONTEXT_ACTIONS = {
  pendientes: showPending,
  ranking: showRanking,
  ver: showBalance,
  historial: showHistory,
  agregar: moveBalance('add'),
  quitar: moveBalance('remove'),
  reiniciar: moveBalance('reset'),
  'eliminar-contexto': deleteContext,
};

const runAction = async (interaction) => {
  const { guildId, member, options } = interaction;
  const action = options.getSubcommand();
  if (!guildId) throw new UserError('Este comando debe usarse dentro de un servidor de Discord.');
  if (action !== 'ver' && !await hasConfiguredEconomyRole(member, guildId)) {
    throw new UserError('Solo quienes tengan un rol de balance configurado en `/setup` pueden usar este comando.');
  }
  if (GUILD_ACTIONS[action]) return GUILD_ACTIONS[action](interaction);
  if (!CONTEXT_ACTIONS[action]) throw new UserError('Operación de balance desconocida.');
  const context = await contexts.requireContext(guildId, options.getString('contexto', true));
  return CONTEXT_ACTIONS[action](interaction, context);
};

const execute = async (interaction) => {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    return await runAction(interaction);
  } catch (error) {
    if (isUserError(error)) return reply(interaction, `❌ ${error.message}`);
    logger.error('Comando balance:', error);
    return reply(interaction, '❌ No se pudo completar la operación de balance.');
  }
};

const autocomplete = async (interaction) => {
  try {
    const action = interaction.options.getSubcommand(false);
    if (!interaction.guildId || (action !== 'ver' && !await hasConfiguredEconomyRole(interaction.member, interaction.guildId))) {
      return interaction.respond([]);
    }
    const available = await contexts.searchContexts(interaction.guildId, interaction.options.getFocused());
    return interaction.respond(available.map((context) => ({ name: context.name, value: context.slug })));
  } catch (error) {
    logger.error('Autocompletado balance:', error);
    return interaction.respond([]);
  }
};

module.exports = { data, execute, autocomplete };
