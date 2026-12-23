const { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const {
  createErrorEmbed, createInfoEmbed, createSuccessEmbed, createWarningEmbed, safeReply,
} = require('../../../shared/discord/status-embeds');
const { createLogger } = require('../../../shared/logger');
const { checkAuthorizedAccess } = require('../../permissions/application/role-check');
const crud = require('../application/template-crud');
const { TemplateTransferError } = require('../domain/template-transfer');

const logger = createLogger('templates');

const MAX_FIELD_LENGTH = 1024;
const CONFIRM_PREFIX = 'template_delete_confirm_';
const CANCEL_PREFIX = 'template_delete_cancel_';
const TEMPLATE_ID_PATTERN = /^[a-f\d]{24}$/i;

const showEmbed = (embed, extra = {}) => ({ embeds: [embed], ...extra });
const showError = (title, description) => showEmbed(createErrorEmbed(title, description));
const showMissing = (name) => showError('Plantilla no encontrada', `No existe una plantilla llamada "${name}".`);
const showConflict = (name) => showError('Nombre ya en uso', `Ya existe una plantilla llamada "${name}".`);

const acknowledge = async (interaction) => {
  if (interaction.deferred || interaction.replied) return;
  if (interaction.isMessageComponent?.()) await interaction.deferUpdate();
  else await interaction.deferReply({ flags: MessageFlags.Ephemeral });
};

const withAccess = (failureTitle, buildReply) => async (interaction) => {
  let reply;
  try {
    await acknowledge(interaction);
    reply = await checkAuthorizedAccess(interaction)
      ? await buildReply(interaction)
      : showError('Sin permisos', 'Necesitas un rol autorizado o ser administrador para gestionar plantillas.');
  } catch (error) {
    const isExpected = error instanceof TemplateTransferError;
    if (!isExpected) logger.error(`${failureTitle}:`, error);
    reply = showError(failureTitle, isExpected ? error.message : 'No se pudo completar la operación. Inténtalo de nuevo.');
  }
  await safeReply(interaction, { components: [], ...reply, flags: MessageFlags.Ephemeral });
};

const readName = ({ options }, option = 'template') => options.getString(option, true);

const executeList = withAccess('Error al listar', async ({ guild }) => {
  const templates = await crud.list({ guildId: guild.id, guildName: guild.name });
  if (templates.length === 0) {
    return showEmbed(createInfoEmbed('No hay plantillas', 'Usa `/template create` para crear la primera.'));
  }
  const names = templates.map(({ title }, index) => `**${index + 1}.** ${title}`).join('\n');
  return showEmbed(createSuccessEmbed('Plantillas disponibles', `Hay ${templates.length} en este servidor.`, [
    { name: 'Lista', value: names.length > MAX_FIELD_LENGTH ? `${names.slice(0, MAX_FIELD_LENGTH - 1)}…` : names },
  ]));
});

const executeClone = withAccess('Error al clonar', async (interaction) => {
  const { guild } = interaction;
  const sourceName = readName(interaction);
  const targetName = readName(interaction, 'name');
  const { status, source, template } = await crud.clone({
    guildId: guild.id, guildName: guild.name, sourceName, targetName,
  });
  if (status === 'not-found') return showMissing(sourceName);
  if (status === 'conflict') return showConflict(targetName);
  return showEmbed(createSuccessEmbed('Plantilla clonada', `Se creó "${template.title}" a partir de "${source.title}".`));
});

const executeRename = withAccess('Error al renombrar', async (interaction) => {
  const currentName = readName(interaction);
  const targetName = readName(interaction, 'new_template_name');
  const { status, template } = await crud.rename({ guildId: interaction.guild.id, currentName, targetName });
  if (status === 'not-found') return showMissing(currentName);
  if (status === 'conflict') return showConflict(targetName);
  if (status === 'unchanged') return showEmbed(createInfoEmbed('Sin cambios', 'La plantilla ya tenía ese nombre.'));
  return showEmbed(createSuccessEmbed('Plantilla renombrada', `"${currentName}" ahora se llama "${template.title}".`));
});

const executeExport = withAccess('Error al exportar', async (interaction) => {
  const templateName = readName(interaction);
  const exported = await crud.exportTemplate({ guildId: interaction.guild.id, templateName });
  if (!exported) return showMissing(templateName);
  const { bytes, content, fileName, template } = exported;
  const embed = createSuccessEmbed('Plantilla exportada', `"${template.title}" está lista para descargar.`, [
    { name: 'Archivo', value: fileName, inline: true },
    { name: 'Tamaño', value: `${(bytes / 1024).toFixed(2)} KB`, inline: true },
  ]);
  return showEmbed(embed, { files: [new AttachmentBuilder(Buffer.from(content, 'utf8'), { name: fileName })] });
});

const executeImport = withAccess('Error al importar', async (interaction) => {
  const { guild, options } = interaction;
  const templateName = readName(interaction, 'template_name');
  const { status, template } = await crud.importTemplate({
    guildId: guild.id, guildName: guild.name, templateName, attachment: options.getAttachment('json', true),
  });
  if (status === 'conflict') return showConflict(templateName);
  return showEmbed(createSuccessEmbed('Plantilla importada', `"${template.title}" ya se puede usar en \`/raid create\`.`));
});

const executeDelete = withAccess('Error al eliminar', async (interaction) => {
  const templateName = readName(interaction);
  const template = await crud.findByName({ guildId: interaction.guild.id, templateName });
  if (!template) return showMissing(templateName);
  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`${CONFIRM_PREFIX}${template._id}`).setLabel('Sí, eliminar').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`${CANCEL_PREFIX}${template._id}`).setLabel('Cancelar').setStyle(ButtonStyle.Secondary),
  );
  return {
    ...showEmbed(createWarningEmbed('Confirmar eliminación', `¿Eliminar definitivamente **${template.title}**? Esta acción no se puede deshacer.`)),
    components: [buttons],
  };
});

const cancelDelete = withAccess('Error al cancelar', async () => (
  showEmbed(createInfoEmbed('Eliminación cancelada', 'La plantilla permanece intacta.'))
));

const confirmDelete = withAccess('Error al eliminar', async ({ customId, guild }) => {
  const templateId = customId.slice(CONFIRM_PREFIX.length);
  if (!TEMPLATE_ID_PATTERN.test(templateId)) {
    return showError('Panel inválido', 'Este botón ya no es válido. Ejecuta `/template delete` de nuevo.');
  }
  const deleted = await crud.deleteTemplate({ guildId: guild.id, templateId });
  return deleted
    ? showEmbed(createSuccessEmbed('Plantilla eliminada', `Se eliminó **${deleted.title}** correctamente.`))
    : showError('Plantilla no encontrada', 'Ya no existe o pertenece a otro servidor.');
});

const handleDeleteInteraction = async (interaction) => {
  const customId = interaction.customId || '';
  if (customId.startsWith(CANCEL_PREFIX)) await cancelDelete(interaction);
  else if (customId.startsWith(CONFIRM_PREFIX)) await confirmDelete(interaction);
  else return false;
  return true;
};

const autocomplete = async (interaction) => {
  try {
    const subcommand = interaction.options.getSubcommand();
    if (!['edit', 'delete', 'clone', 'export', 'rename'].includes(subcommand)) return;
    const choices = await crud.autocomplete({ guildId: interaction.guild.id, query: interaction.options.getFocused() });
    if (!interaction.responded && !interaction.deferred && !interaction.replied) await interaction.respond(choices);
  } catch (error) {
    logger.error('template autocomplete:', error);
    if (!interaction.responded && !interaction.deferred && !interaction.replied) await interaction.respond([]).catch(() => {});
  }
};

module.exports = {
  autocomplete,
  executeClone,
  executeDelete,
  executeExport,
  executeImport,
  executeList,
  executeRename,
  handleDeleteInteraction,
};
