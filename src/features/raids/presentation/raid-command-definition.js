const { ChannelType, SlashCommandBuilder, InteractionContextType } = require('discord.js');

const RAID_ID_LENGTH = 6;
const LIMITS = Object.freeze({ title: 256, description: 4000, color: 7, image: 1000, reminder: 10, roles: 1000 });

const text = (name, description, { required = false, min, max, autocomplete } = {}) => (option) => {
  option.setName(name).setDescription(description).setRequired(required);
  if (min) option.setMinLength(min);
  if (max) option.setMaxLength(max);
  if (autocomplete) option.setAutocomplete(true);
  return option;
};

const roleList = (name, description) => text(name, description, { max: LIMITS.roles, autocomplete: true });

const channel = (name, description, ...types) => (option) => option
  .setName(name)
  .setDescription(description)
  .addChannelTypes(...types)
  .setRequired(false);

const integer = (name, description, min, max) => (option) => option
  .setName(name)
  .setDescription(description)
  .setRequired(false)
  .setMinValue(min)
  .setMaxValue(max);

const toggle = (name, description) => (option) => option.setName(name).setDescription(description).setRequired(false);

const defineCreate = (subcommand) => subcommand
  .setName('create')
  .setDescription('Crea un raid usando una plantilla')
  .addStringOption(text('template', 'Selecciona la plantilla para esta actividad', { required: true, autocomplete: true }))
  .addStringOption(text('time', 'Hora del evento en UTC (formato HH:MM) ej: "17:00", "21:30"', { required: true, min: 4, max: 5 }))
  .addStringOption(text('title', 'Especifica un título personalizado para la actividad (opcional)', { max: LIMITS.title }))
  .addStringOption(text('description', 'Especifica una descripción personalizada para la actividad (opcional)', { max: LIMITS.description }))
  .addStringOption(text('color', 'Especifica el color del embed en formato hexadecimal (#FFFFFF) (opcional)', { max: LIMITS.color }))
  .addStringOption(text('image', 'Proporciona una URL para la imagen del embed (opcional)', { max: LIMITS.image }))
  .addStringOption(text('reminder', 'Antelación del recordatorio, ej: "10", "30m", "1h" (opcional)', { max: LIMITS.reminder }))
  .addStringOption(roleList('roles_to_notify', 'Roles a notificar: escribe un nombre o ID, o selecciónalos en la lista posterior (opcional)'))
  .addChannelOption(channel('activity_category', 'Categoría donde se creará la sala de voz (opcional)', ChannelType.GuildCategory))
  .addChannelOption(channel('activity_channel', 'Canal donde se publicará el ping (opcional)', ChannelType.GuildText, ChannelType.GuildAnnouncement))
  .addStringOption(roleList('roles_to_join', 'Roles que pueden inscribirse; vacío permite a cualquiera'))
  .addStringOption(roleList('excluded_roles', 'Roles que no pueden participar en este raid (opcional)'))
  .addRoleOption(toggle('voice_visibility_role', 'Rol que podrá ver la sala al iniciar; vacío = solo participantes'))
  .addIntegerOption(integer('looters', 'Número máximo de looters permitidos (opcional)', 1, 100))
  .addBooleanOption(toggle('thread', 'Crea un hilo privado para los anotados; el líder decide cuándo borrarlo (opcional)'));

const defineKick = (subcommand) => subcommand
  .setName('kick')
  .setDescription('Expulsa a un participante inscrito del raid')
  .addStringOption(text('raid_id', 'ID de 6 caracteres del raid (visible en el footer del embed)', { required: true }))
  .addUserOption((option) => option.setName('usuario').setDescription('Usuario a expulsar del raid').setRequired(true));

const defineEdit = (subcommand) => subcommand
  .setName('edit')
  .setDescription('Edita parámetros de un raid activo')
  .addStringOption(text('raid_id', 'ID de 6 caracteres del raid', { required: true, min: RAID_ID_LENGTH, max: RAID_ID_LENGTH }))
  .addStringOption(text('title', 'Nuevo título del raid (opcional)', { max: LIMITS.title }))
  .addStringOption(text('time', 'Nueva hora en UTC (formato HH:MM, opcional)', { min: 4, max: 5 }))
  .addStringOption(text('description', 'Nueva descripción del raid (opcional)', { max: LIMITS.description }))
  .addStringOption(text('color', 'Nuevo color en hexadecimal (#FFFFFF, opcional)', { max: LIMITS.color }))
  .addStringOption(text('image', 'Nueva URL de imagen (opcional)', { max: LIMITS.image }))
  .addStringOption(text('reminder', 'Nuevo recordatorio: 10m, 1h o 0 para desactivar (opcional)', { max: LIMITS.reminder }))
  .addStringOption(roleList('roles_to_notify', 'Nuevos roles a notificar, separados por coma (opcional)'))
  .addStringOption(roleList('roles_to_join', 'Nuevos roles que pueden inscribirse; vacío permite a cualquiera'))
  .addStringOption(roleList('excluded_roles', 'Nuevos roles excluidos; vacío elimina la exclusión'))
  .addIntegerOption(integer('looters', 'Nuevo máximo de looters, 0 para desactivar (opcional)', 0, 100))
  .addBooleanOption(toggle('thread', 'Crear un hilo privado si todavía no existe (opcional)'));

const defineClose = (subcommand) => subcommand
  .setName('close')
  .setDescription('Cierra manualmente un raid activo')
  .addStringOption(text('raid_id', 'ID de 6 caracteres del raid', { required: true }));

const data = new SlashCommandBuilder()
  .setName('raid')
  .setContexts(InteractionContextType.Guild)
  .setDescription('Gestiona raids del servidor')
  .addSubcommand(defineCreate)
  .addSubcommand(defineKick)
  .addSubcommand(defineEdit)
  .addSubcommand(defineClose);

module.exports = { data };
