# Convoca

[![CI](https://github.com/EdwinJPA/convoca/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/EdwinJPA/convoca/actions/workflows/ci.yml?query=branch%3Amain)
[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-blue.svg)](LICENSE)
![Node.js](https://img.shields.io/badge/node-%E2%89%A5%2022.12-339933)

Bot de Discord para organizar raids de Albion Online: composiciones por armas, inscripciones, lista de espera, asistencia, salas de voz y registro de gremios, sin salir de Discord.

| | |
| --- | --- |
| **Bot** | Node.js 22, discord.js 14, Express 5 |
| **Datos** | MongoDB con Mongoose 9 |
| **Calidad** | `node:test`, MongoDB real en las pruebas de integración, ESLint, GitHub Actions |

## El problema

Una raid de 20 personas necesita armas concretas en cantidades concretas. Coordinarla con mensajes de chat termina en plazas duplicadas, suplentes olvidados y nadie seguro de quién asistió. Convoca convierte esa composición en un panel interactivo donde cada plaza existe, se ocupa y se libera de forma verificable.

<p align="center">
  <img src="docs/images/raid.png" alt="Panel de una raid en Discord con las plazas por arma, un jugador inscrito y los botones de lista de espera, no puedo ir e iniciar evento" width="380">
  <img src="docs/images/template-editor.png" alt="Editor de plantillas en Discord con la información y los grupos de armas de una composición" width="440">
</p>

## Cómo funciona

<p align="center">
  <img src="docs/images/raid-lifecycle.svg" alt="Ciclo de vida de una raid: el líder la crea y confirma, Convoca la publica, los jugadores eligen arma o esperan plaza, y al iniciar se abre la sala de voz y se registra la asistencia" width="880">
</p>

1. **Preparar.** El líder elige plantilla y hora con `/raid create`. Un panel privado permite ajustar armas, cupos y roles antes de publicar; la sesión caduca a los 15 minutos.
2. **Inscribir.** Cada jugador elige un arma. Si no queda plaza, puede entrar en la lista de espera; cuando alguien libera una compatible, el bot asigna la plaza y le avisa por mensaje directo.
3. **Cerrar.** Al pulsar **Iniciar** se cierran las inscripciones, se crea la sala de voz y el líder registra quién participó. También puede finalizar la raid sin crear sala.

## Funciones

- **Raids:** plazas por arma, límites por grupo, looters, recordatorios, hilo privado y sala de voz restringida a los participantes.
- **Lista de espera inteligente:** el jugador elige un arma y el bot lo promueve a la primera plaza compatible que se libere.
- **Plantillas:** editor visual para crear, clonar, importar y exportar composiciones.
- **Asistencia:** el cierre conserva quién participó y quién faltó.
- **Registro de gremios:** valida personajes con la API de Albion, asigna roles y revisa la pertenencia a diario. Expulsar a quien deja el gremio es opcional.
- **Economía:** deudas por categoría con historial y canal de auditoría, y reparto de botín.
- **Servidor:** salas de voz temporales, bienvenida y despedida, reloj UTC y notificaciones con confirmación.
- **Mazmorras:** `/mapa` interpreta los datos hexadecimales de un mapa avaloniano.
- **Privacidad:** el bot no lee mensajes; no pide el permiso *Message Content*.

## Comandos

| Comando | Uso | Acceso |
| --- | --- | --- |
| `/setup` | Asistente de configuración inicial | Administración |
| `/raid create · edit · kick · close` | Ciclo de vida de una raid | Administración o rol gestor |
| `/template list · create · edit · delete · clone · rename · import · export` | Composiciones reutilizables | Administración o rol gestor |
| `/notify` | Aviso con confirmación de asistencia | Administración o rol gestor |
| `/split` | Reparto de botín con impuesto | Administración o rol gestor |
| `/balance` | Deudas, movimientos y ranking | Rol de balance; `ver` es público |
| `/setup-registro`, `/registro-panel` | Registro de gremios | Administración |
| `/registro-miembros` | Bienvenida y despedida | Administración |
| `/setup-utc` | Canal con la hora UTC | Administración |
| `/mapa` | Jefes y cofres de un mapa de mazmorra | Todos |
| `/status` | Estado del servidor | Administración |
| `/show_all_weapons`, `/show_all_categories` | Catálogo de armas | Administración o rol gestor |

## Arquitectura

El código se organiza por funcionalidad y, dentro de cada una, por capas. Las dependencias apuntan hacia el dominio.

<p align="center">
  <img src="docs/images/architecture.svg" alt="Discord envía eventos a app, que los enruta a presentation; esta ejecuta casos de uso en application, que aplica las reglas de domain y usa infrastructure para acceder a MongoDB y a la API de Albion" width="700">
</p>

| Capa | Responsabilidad |
| --- | --- |
| `presentation` | Comandos, paneles y formularios de Discord |
| `application` | Casos de uso, tareas programadas y coordinación |
| `domain` | Reglas puras, sin Discord ni base de datos |
| `infrastructure` | Modelos de Mongoose y cliente de la API de Albion |

El diagrama muestra el recorrido principal. Las raids añaden `rendering`, que convierte su estado en mensajes de Discord.

```text
src/
├── app/            arranque, eventos, enrutador, HTTP y registro de comandos
├── config/         variables de entorno e identidad visual
├── database/       conexión, colecciones, índices y migraciones
├── features/       raids, templates, registration, economy, weapons…
└── shared/         utilidades comunes de Discord, tiempo y registro de errores
docs/               arquitectura, guías y fuentes de los diagramas
examples/templates/ composiciones listas para importar
scripts/            publicación de comandos en Discord
tests/              pruebas organizadas por funcionalidad
```

`tests/app/architecture.test.js` hace cumplir estos límites: un dominio que importe discord.js, una capa que se salte la jerarquía o una dependencia circular hacen fallar las pruebas.

### Qué ocurre al elegir un arma

<p align="center">
  <img src="docs/images/raid-signup.svg" alt="Secuencia de inscripción: el manejador valida estado y roles, el registro da turno, las reglas asignan la plaza, MongoDB guarda el estado y se actualiza el panel" width="880">
</p>

Dos personas pueden pulsar la misma plaza en el mismo instante. Como cada raid procesa sus cambios de uno en uno, la primera la obtiene y la segunda recibe el motivo del rechazo. El panel solo se actualiza después de guardar; si el guardado falla, se avisa al jugador y el estado se vuelve a leer desde MongoDB.

### Decisiones técnicas

| Reto | Solución |
| --- | --- |
| Dos jugadores pulsan la misma plaza a la vez | Cola por raid: cada cambio se aplica en serie |
| Muchas inscripciones seguidas saturan la API | Las ediciones pendientes del mensaje se agrupan en una sola |
| Un reinicio pierde lo que vivía en memoria | Al arrancar se recuperan raids, botones, recordatorios y salas |
| La API de Albion falla o devuelve datos parciales | Reintentos y varias confirmaciones antes de retirar un rol o expulsar |
| Discord limita campos, caracteres y opciones | Embeds paginados y buscador privado para raids grandes |
| Un error aislado podría tumbar el bot | Aislamiento por evento, registro limitado y cierre ordenado |

El detalle está en [docs/architecture.md](docs/architecture.md).

## Instalación

Necesitas Node.js 22.12 o superior y una aplicación en el [portal de desarrolladores de Discord](https://discord.com/developers/applications).

1. Clona el proyecto e instala las dependencias.

   ```bash
   git clone https://github.com/EdwinJPA/convoca.git
   cd convoca
   npm ci
   cp .env.example .env
   ```

2. Activa el intent **Server Members** en la sección *Bot* del portal.
3. Completa `.env`.

   | Variable | Obligatoria | Descripción |
   | --- | --- | --- |
   | `DISCORD_TOKEN` | Sí | Token del bot. También se acepta `TOKEN` |
   | `CLIENT_ID` | Sí | ID de la aplicación |
   | `MONGODB_URI` | Sí | Cadena de conexión. El ejemplo apunta a la base de datos local |
   | `GUILD_ID` | No | Si existe, activa el modo desarrollo y registra los comandos solo en ese servidor |
   | `BOT_OWNER_ID` | No | Usuario mostrado como contacto de soporte |
   | `REGISTRATION_COMMAND_GUILD_IDS` | No | Servidores que reciben al instante los paneles de registro, separados por comas |
   | `BRAND_ICON_URL` | No | Icono de los embeds |
   | `PORT` | No | Puerto HTTP. Por defecto, 3000 |
   | `LOG_LEVEL` | No | `debug`, `info`, `warn`, `error` o `silent`. Por defecto, `info` |

4. Invita al bot con los scopes `bot` y `applications.commands`. Según las funciones que uses necesitará ver canales, enviar mensajes, insertar enlaces, adjuntar archivos, usar emojis externos, crear y gestionar hilos, gestionar canales y roles, conectar, hablar y transmitir en voz, mover miembros, establecer el estado de los canales de voz, gestionar apodos y, si activas esa opción, expulsar miembros.
5. Inicia la base de datos local. La primera vez descarga MongoDB; los datos se conservan en `.data/mongodb`.

   ```bash
   npm run db:local
   ```

6. Inicia el bot en otra terminal y ejecuta `/setup` en tu servidor.

   ```bash
   npm run dev
   ```

### Con Docker

Con `.env` completo, este comando levanta el bot y MongoDB. `MONGODB_URI` se configura solo.

```bash
docker compose up --build
```

### Emojis

Los emojis de las armas pertenecen a la aplicación de Discord que los subió. Con una aplicación propia, súbelos y actualiza sus IDs en `src/features/weapons/data`.

## Desarrollo

| Comando | Acción |
| --- | --- |
| `npm run dev` | Inicia con recarga y `.env` |
| `npm run db:local` | Inicia un MongoDB local y persistente, sin instalarlo |
| `npm start` | Inicia con las variables del sistema |
| `npm run check` | ESLint y todas las pruebas |
| `npm test` | Todas las pruebas; no necesitan Discord ni una base de datos propia |
| `npm run test:unit` | Solo las rápidas |
| `npm run test:integration` | Contra un MongoDB temporal que se descarga solo |
| `npm run test:coverage` | Todas, con cobertura |
| `npm run commands:list` | Lista los comandos registrados |
| `npm run commands:deploy` | Publica los comandos |
| `npm run commands:clear` | Elimina los comandos registrados |

GitHub Actions ejecuta ESLint, las pruebas y la construcción de la imagen de Docker en cada pull request y en cada cambio de `main`. Consulta [cómo contribuir](.github/CONTRIBUTING.md).

## Despliegue

El bot es un proceso Node.js de larga duración. Puedes desplegar la imagen de Docker o ejecutarlo directamente: configura las variables, usa `npm ci --omit=dev` para instalar y `npm start` para iniciar. `GET /health` informa del estado de la conexión con Discord. Debe ejecutarse **una sola instancia**, porque el bloqueo de cada raid vive en memoria.

## Documentación

- [Arquitectura y decisiones](docs/architecture.md)
- [Registro de gremios](docs/guild-registration.md)
- [Asistente de configuración y economía](src/features/setup/README.md)
- [Plantillas](src/features/templates/README.md)

## Licencia

[MIT](LICENSE) © Edwin J. Páez.

Proyecto de la comunidad, sin relación con Sandbox Interactive GmbH. Albion Online es una marca de su propietario.
