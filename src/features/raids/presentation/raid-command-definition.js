const { ChannelType, SlashCommandBuilder, InteractionContextType } = require('discord.js');

const data = new SlashCommandBuilder()
  .setName("raid")
  .setContexts(InteractionContextType.Guild)
  .setDescription("Gestiona raids del servidor")
  .addSubcommand((sub) =>
    sub
      .setName("create")
      .setDescription("Crea un raid usando una plantilla")
      .addStringOption((option) =>
        option
          .setName("template")
          .setDescription("Selecciona la plantilla para esta actividad")
          .setRequired(true)
          .setAutocomplete(true)
      )
      .addStringOption((option) =>
        option
          .setName("time")
          .setDescription(
            'Hora del evento en UTC (formato HH:MM) ej: "17:00", "21:30"'
          )
          .setRequired(true)
          .setMinLength(4)
          .setMaxLength(5)
      )
      .addStringOption((option) =>
        option
          .setName("title")
          .setDescription(
            "Especifica un título personalizado para la actividad (opcional)"
          )
          .setRequired(false)
          .setMaxLength(256)
      )
      .addStringOption((option) =>
        option
          .setName("description")
          .setDescription(
            "Especifica una descripción personalizada para la actividad (opcional)"
          )
          .setRequired(false)
          .setMaxLength(4000)
      )
      .addStringOption((option) =>
        option
          .setName("color")
          .setDescription(
            "Especifica el color del embed en formato hexadecimal (#FFFFFF) (opcional)"
          )
          .setRequired(false)
          .setMaxLength(7)
      )
      .addStringOption((option) =>
        option
          .setName("image")
          .setDescription(
            "Proporciona una URL para la imagen del embed (opcional)"
          )
          .setRequired(false)
          .setMaxLength(1000)
      )
      .addStringOption((option) =>
        option
          .setName("reminder")
          .setDescription(
            'Antelación del recordatorio, ej: "10", "30m", "1h" (opcional)'
          )
          .setRequired(false)
          .setMaxLength(10)
      )
      .addStringOption((option) =>
        option
          .setName("roles_to_notify")
          .setDescription(
            "Roles a notificar: escribe un nombre o ID, o selecciónalos en la lista posterior (opcional)"
          )
          .setRequired(false)
          .setMaxLength(1000)
          .setAutocomplete(true)
      )
      .addChannelOption((option) =>
        option
          .setName('activity_category')
          .setDescription('Categoría donde se creará la sala de voz (opcional)')
          .addChannelTypes(ChannelType.GuildCategory)
          .setRequired(false)
      )
      .addChannelOption((option) =>
        option
          .setName('activity_channel')
          .setDescription('Canal donde se publicará el ping (opcional)')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName('roles_to_join')
          .setDescription('Roles que pueden inscribirse; vacío permite a cualquiera')
          .setRequired(false)
          .setMaxLength(1000)
          .setAutocomplete(true)
      )
      .addStringOption((option) =>
        option
          .setName('excluded_roles')
          .setDescription('Roles que no pueden participar en este raid (opcional)')
          .setRequired(false)
          .setMaxLength(1000)
          .setAutocomplete(true)
      )
      .addRoleOption((option) =>
        option
          .setName('voice_visibility_role')
          .setDescription('Rol que podrá ver la sala al iniciar; vacío = solo participantes')
          .setRequired(false)
      )
      .addIntegerOption((option) =>
        option
          .setName("looters")
          .setDescription("Número máximo de looters permitidos (opcional)")
          .setRequired(false)
          .setMinValue(1)
          .setMaxValue(100)
      )
      .addBooleanOption((option) =>
        option
          .setName("thread")
          .setDescription(
            "Crea un hilo privado para los anotados; el líder decide cuándo borrarlo (opcional)"
          )
          .setRequired(false)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("kick")
      .setDescription("Expulsa a un participante inscrito del raid")
      .addStringOption((option) =>
        option
          .setName("raid_id")
          .setDescription("ID de 6 caracteres del raid (visible en el footer del embed)")
          .setRequired(true)
      )
      .addUserOption((option) =>
        option
          .setName("usuario")
          .setDescription("Usuario a expulsar del raid")
          .setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("edit")
      .setDescription("Edita parámetros de un raid activo")
      .addStringOption((option) =>
        option
          .setName("raid_id")
          .setDescription("ID de 6 caracteres del raid")
          .setRequired(true)
          .setMinLength(6)
          .setMaxLength(6)
      )
      .addStringOption((option) =>
        option
          .setName("title")
          .setDescription("Nuevo título del raid (opcional)")
          .setRequired(false)
          .setMaxLength(256)
      )
      .addStringOption((option) =>
        option
          .setName("time")
          .setDescription('Nueva hora en UTC (formato HH:MM, opcional)')
          .setRequired(false)
          .setMinLength(4)
          .setMaxLength(5)
      )
      .addStringOption((option) =>
        option
          .setName("description")
          .setDescription("Nueva descripción del raid (opcional)")
          .setRequired(false)
          .setMaxLength(4000)
      )
      .addStringOption((option) =>
        option
          .setName("color")
          .setDescription("Nuevo color en hexadecimal (#FFFFFF, opcional)")
          .setRequired(false)
          .setMaxLength(7)
      )
      .addStringOption((option) =>
        option
          .setName("image")
          .setDescription("Nueva URL de imagen (opcional)")
          .setRequired(false)
          .setMaxLength(1000)
      )
      .addStringOption((option) =>
        option
          .setName("reminder")
          .setDescription("Nuevo recordatorio: 10m, 1h o 0 para desactivar (opcional)")
          .setRequired(false)
          .setMaxLength(10)
      )
      .addStringOption((option) =>
        option
          .setName("roles_to_notify")
          .setDescription("Nuevos roles a notificar, separados por coma (opcional)")
          .setRequired(false)
          .setMaxLength(1000)
          .setAutocomplete(true)
      )
      .addStringOption((option) =>
        option
          .setName('roles_to_join')
          .setDescription('Nuevos roles que pueden inscribirse; vacío permite a cualquiera')
          .setRequired(false)
          .setMaxLength(1000)
          .setAutocomplete(true)
      )
      .addStringOption((option) =>
        option
          .setName('excluded_roles')
          .setDescription('Nuevos roles excluidos; vacío elimina la exclusión')
          .setRequired(false)
          .setMaxLength(1000)
          .setAutocomplete(true)
      )
      .addIntegerOption((option) =>
        option
          .setName("looters")
          .setDescription("Nuevo máximo de looters, 0 para desactivar (opcional)")
          .setRequired(false)
          .setMinValue(0)
          .setMaxValue(100)
      )
      .addBooleanOption((option) =>
        option
          .setName("thread")
          .setDescription("Crear un hilo privado si todavía no existe (opcional)")
          .setRequired(false)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("close")
      .setDescription("Cierra manualmente un raid activo")
      .addStringOption((option) =>
        option
          .setName("raid_id")
          .setDescription("ID de 6 caracteres del raid")
          .setRequired(true)
      )
  );

module.exports = { data };
