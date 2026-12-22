# Arquitectura

## Capas

| Capa | Responsabilidad | Puede depender de |
| --- | --- | --- |
| `domain` | Reglas puras sobre datos simples | Otros módulos de dominio |
| `application` | Casos de uso, coordinación y tareas programadas | `domain`, `infrastructure`, `rendering` |
| `infrastructure` | Modelos de Mongoose y cliente de la API de Albion | Paquetes externos |
| `rendering` | Conversión del estado de una raid en mensajes de Discord | `domain` |
| `presentation` | Comandos, paneles, formularios y manejadores | Todas las anteriores |

No todas las funcionalidades necesitan todas las capas. `src/app` conecta las piezas y ningún otro módulo depende de él. `src/shared` no conoce las funcionalidades.

## Arranque

1. Se instalan las protecciones del proceso y el servidor HTTP.
2. Se validan las variables de entorno.
3. Se conecta MongoDB, se crean colecciones e índices y se cargan las armas nuevas del catálogo.
4. Se registran los eventos y los comandos.
5. Al conectar con Discord se ejecutan las tareas de recuperación. Cada una está aislada: el fallo de una no detiene las demás.

## Estado de una raid

MongoDB guarda el estado completo: grupos, plazas, lista de espera, ausencias y looters. `raid-registry` mantiene en memoria las raids activas para responder rápido y aporta dos garantías:

- **Orden:** los cambios de una misma raid pasan por una cola. Las raids distintas no se bloquean entre sí.
- **Agrupación:** si llegan cambios mientras Discord procesa una edición, se envía una sola edición posterior con el estado final.

Si el guardado falla, la raid se descarta de memoria y la siguiente acción la lee otra vez desde MongoDB.

Al reiniciar, `raid-recovery` vuelve a enlazar los mensajes, reprograma los recordatorios, migra los formatos antiguos y cierra las raids que superaron su hora en más de dos horas. Los hilos privados nunca se borran automáticamente: decide el líder.

## Interacciones

Cada componente lleva un `customId` con prefijo. `interaction-router` elige el manejador mediante una tabla de rutas. Los paneles de edición validan además usuario, servidor y caducidad, de modo que conocer un `customId` no da acceso a la sesión de otra persona.

## Permisos

Cada comando declara su política en `command-filter`. Una prueba falla si se añade un comando sin política. Si la comprobación produce un error, el acceso se deniega.

## Entornos

La presencia de `GUILD_ID` decide el entorno. Así, el registro de comandos y el catálogo de armas no pueden quedar en modos distintos. Existen dos catálogos porque los emojis personalizados pertenecen a la aplicación de Discord que los subió.

## Calidad del código

ESLint limita la complejidad (20), la profundidad (3), los parámetros (5) y la longitud de las funciones (100 líneas), y prohíbe que el dominio importe Discord, Express o Mongoose. Los paneles y botones se resuelven con tablas de acciones en lugar de cadenas de condiciones.

## Pruebas

Las unitarias simulan Discord y no usan base de datos. Las de integración levantan un MongoDB real y temporal con réplica, y recorren el camino completo: enrutador, permisos, casos de uso, modelos y persistencia. Entre otros casos comprueban que pulsaciones simultáneas no superan el cupo y que una raid sobrevive a un reinicio.

## Límites conocidos

- El bloqueo por raid vive en memoria, por lo que solo puede ejecutarse una instancia. Escalar exigiría un bloqueo distribuido.
- Los recordatorios usan temporizadores del proceso y se reconstruyen al arrancar.
- La API de Albion informa del gremio de un personaje, pero no demuestra que pertenezca a quien lo registra.
