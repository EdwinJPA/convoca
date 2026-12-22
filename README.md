# Convoca

[![CI](https://github.com/EdwinJPA/convoca/actions/workflows/ci.yml/badge.svg)](https://github.com/EdwinJPA/convoca/actions/workflows/ci.yml)
[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-blue.svg)](LICENSE)
![Node.js](https://img.shields.io/badge/node-%E2%89%A5%2022.12-339933)

Bot de Discord para organizar raids de Albion Online: composiciones por armas, inscripciones, lista de espera, asistencia, salas de voz y registro de gremios, sin salir de Discord.

| | |
| --- | --- |
| **Bot** | Node.js 22, discord.js 14, Express 5 |
| **Datos** | MongoDB con Mongoose 8 |
| **Web** | Angular 21, Tailwind CSS 4 |
| **Calidad** | `node:test`, ESLint, GitHub Actions |

## El problema

Una raid de 20 personas necesita armas concretas en cantidades concretas. Coordinarla con mensajes de chat termina en plazas duplicadas, suplentes olvidados y nadie seguro de quién asistió. Convoca convierte esa composición en un panel interactivo donde cada plaza existe, se ocupa y se libera de forma verificable.

<p align="center">
  <img src="website/public/evidencias/raid-avalon-02.png" alt="Raid finalizada con asistencia, looters y lista de espera; los nombres están ocultos" width="320">
</p>

## Funciones

- **Raids:** plazas por arma, límites por grupo, looters, recordatorios, hilo privado y sala de voz restringida a los participantes.
- **Lista de espera inteligente:** el jugador elige un arma y el bot lo promueve a la primera plaza compatible que se libere.
- **Plantillas:** editor visual para crear, clonar, importar y exportar composiciones.
- **Asistencia:** el cierre conserva quién participó y quién faltó.
- **Registro de gremios:** valida personajes con la API de Albion, asigna roles y revisa la pertenencia a diario.
- **Economía:** deudas por categoría con historial y canal de auditoría, y reparto de botín.
- **Servidor:** salas de voz temporales, bienvenida y despedida, reloj UTC y notificaciones con confirmación.
- **Mazmorras:** interpreta los datos hexadecimales de un mapa avaloniano pegados en el chat.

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
| `/status` | Estado del servidor | Administración |
| `/show_all_weapons`, `/show_all_categories` | Catálogo de armas | Administración o rol gestor |

## Arquitectura

El código se organiza por funcionalidad y, dentro de cada una, por capas. Las dependencias apuntan hacia el dominio.

```mermaid
flowchart LR
  Discord((Discord)) --> Router
  Host((Hosting)) --> Http[Servidor HTTP]

  subgraph App[src/app]
    Router[Eventos y enrutador]
    Http
    Startup[Tareas de arranque]
  end

  subgraph Feature[src/features/*]
    Presentation[presentation<br/>comandos y paneles]
    Application[application<br/>casos de uso]
    Domain[domain<br/>reglas puras]
    Infrastructure[infrastructure<br/>modelos y API externa]
  end

  Router --> Presentation
  Startup --> Application
  Presentation --> Application
  Presentation --> Domain
  Application --> Domain
  Application --> Infrastructure
  Infrastructure --> Mongo[(MongoDB)]
  Infrastructure --> Albion[API de Albion Online]
```

```text
src/
├── app/            arranque, eventos, enrutador, HTTP y registro de comandos
├── config/         variables de entorno e identidad visual
├── database/       conexión, colecciones, índices y migraciones
├── features/       raids, templates, registration, economy, weapons…
└── shared/         utilidades comunes de Discord, tiempo y registro de errores
examples/templates/ composiciones listas para importar
scripts/            publicación de comandos en Discord
tests/              pruebas organizadas por funcionalidad
website/            página de presentación en Angular
```

`tests/app/architecture.test.js` hace cumplir estos límites: un dominio que importe discord.js, una capa que se salte la jerarquía o una dependencia circular hacen fallar las pruebas.

### Qué ocurre al inscribirse

```mermaid
sequenceDiagram
  actor Jugador
  participant Router as Enrutador
  participant Registry as Registro de raids
  participant State as Dominio
  participant Mongo as MongoDB
  Jugador->>Router: elige un arma
  Router->>Registry: bloquea la raid
  Registry->>State: joinSlot
  State-->>Registry: plaza asignada o motivo de rechazo
  Registry->>Mongo: guarda el estado
  Registry-->>Jugador: panel actualizado
```

### Decisiones técnicas

| Reto | Solución |
| --- | --- |
| Dos jugadores pulsan la misma plaza a la vez | Cola por raid: cada cambio se aplica en serie |
| Muchas inscripciones seguidas saturan la API | Las ediciones pendientes del mensaje se agrupan en una sola |
| Un reinicio pierde lo que vivía en memoria | Al arrancar se recuperan raids, botones, recordatorios y salas |
| La API de Albion falla o devuelve datos parciales | Reintentos y varias confirmaciones antes de retirar un rol o expulsar |
| Discord limita campos, caracteres y opciones | Embeds paginados y buscador privado para raids grandes |
| Un error aislado podría tumbar el bot | Aislamiento por evento, registro limitado y cierre ordenado |

El detalle está en [docs/arquitectura.md](docs/arquitectura.md).

## Instalación

Necesitas Node.js 22.12 o superior, una base de datos MongoDB y una aplicación en el [portal de desarrolladores de Discord](https://discord.com/developers/applications).

1. Clona el proyecto e instala las dependencias.

   ```bash
   git clone https://github.com/EdwinJPA/convoca.git
   cd convoca
   npm ci
   cp .env.example .env
   ```

2. Activa los intents **Server Members** y **Message Content** en la sección *Bot* del portal.
3. Completa `.env`.

   | Variable | Obligatoria | Descripción |
   | --- | --- | --- |
   | `DISCORD_TOKEN` | Sí | Token del bot. También se acepta `TOKEN` |
   | `CLIENT_ID` | Sí | ID de la aplicación |
   | `MONGODB_URI` | Sí | Cadena de conexión. Usa una base distinta por entorno |
   | `GUILD_ID` | No | Si existe, activa el modo desarrollo y registra los comandos solo en ese servidor |
   | `BOT_OWNER_ID` | No | Usuario mostrado como contacto de soporte |
   | `REGISTRATION_COMMAND_GUILD_IDS` | No | Servidores que reciben al instante los paneles de registro, separados por comas |
   | `BRAND_ICON_URL` | No | Icono de los embeds |
   | `PORT` | No | Puerto HTTP. Por defecto, 3000 |

4. Invita al bot con los scopes `bot` y `applications.commands`. Según las funciones que uses necesitará ver canales, enviar mensajes, insertar enlaces, adjuntar archivos, usar emojis externos, crear y gestionar hilos, gestionar canales y roles, conectar y mover miembros, gestionar apodos y expulsar miembros.
5. Inicia el bot y ejecuta `/setup` en tu servidor.

   ```bash
   npm run dev
   ```

Los emojis de las armas pertenecen a la aplicación de Discord que los subió. Con una aplicación propia, súbelos y actualiza sus IDs en `src/features/weapons/data`.

## Desarrollo

| Comando | Acción |
| --- | --- |
| `npm run dev` | Inicia con recarga y `.env` |
| `npm start` | Inicia con las variables del sistema |
| `npm run check` | ESLint y todas las pruebas |
| `npm test` | Pruebas; no necesitan Discord ni MongoDB |
| `npm run test:integration` | Prueba de economía contra una base temporal de `MONGODB_URI` |
| `npm run commands:list` | Lista los comandos registrados |
| `npm run commands:deploy` | Publica los comandos |
| `npm run commands:clear` | Elimina los comandos registrados |

GitHub Actions ejecuta ESLint y las pruebas del bot, y prueba y compila la web en cada pull request y en cada cambio de `main`.

## Despliegue

El bot es un proceso Node.js de larga duración: configura las variables, usa `npm ci --omit=dev` para instalar y `npm start` para iniciar. `GET /health` informa del estado de la conexión con Discord. Debe ejecutarse **una sola instancia**, porque el bloqueo de cada raid vive en memoria.

La web se publica como sitio estático con [`render.yaml`](render.yaml). Consulta [website/README.md](website/README.md).

## Documentación

- [Arquitectura y decisiones](docs/arquitectura.md)
- [Registro de gremios](docs/registro-de-gremios.md)
- [Asistente de configuración y economía](src/features/setup/README.md)
- [Plantillas](src/features/templates/README.md)

## Licencia

[MIT](LICENSE) © Edwin J. Páez. Los componentes de `website/src/app/ui` provienen de [spartan/ui](https://www.spartan.ng), también con licencia MIT.

Proyecto de la comunidad, sin relación con Sandbox Interactive GmbH. Albion Online es una marca de su propietario.
