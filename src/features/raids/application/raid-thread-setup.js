const { logDiscordError } = require('../../../shared/logging');
const raidRegistry = require('./raid-registry');
const { createRaidThread, describeThreadFailure, syncRaidThread } = require('./raid-thread');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('raids');

const SYNC_WARNING = 'el hilo se creó, pero su acceso no pudo sincronizarse por completo';
const LINK_WARNING = 'el hilo se creó, pero el mensaje todavía no pudo mostrar el enlace';
const SAVE_WARNING = 'no se pudo vincular el hilo privado; vuelve a editar el raid para reintentarlo';
const UNEXPECTED_WARNING = 'no se pudo completar la creación del hilo privado';

const syncAccess = async (guild, raid) => {
  try {
    const { ok } = await syncRaidThread(guild, raid);
    return ok ? [] : [SYNC_WARNING];
  } catch (error) {
    logger.error(`No se pudo sincronizar el hilo del raid #${raid.eventId}:`, error);
    return [SYNC_WARNING];
  }
};

const showThreadLink = async (raid) => {
  try {
    const rendered = await raidRegistry.renderAndEdit(raid.eventId);
    return rendered ? [] : [LINK_WARNING];
  } catch (error) {
    logger.error(`No se pudo mostrar el hilo del raid #${raid.eventId}:`, error);
    return [LINK_WARNING];
  }
};

const discardThread = async (thread, raid) => {
  try {
    await thread.delete(`Reversión: no se pudo guardar el raid #${raid.eventId}`);
  } catch (error) {
    logDiscordError(`No se pudo revertir el hilo del raid #${raid.eventId}`, error);
  }
};

const attachThread = async ({ channel, guild, raid }) => {
  const result = await createRaidThread({ channel, guild, raid });
  if (!result.ok) return { thread: null, warnings: [describeThreadFailure(result)] };
  raid.threadId = result.thread.id;
  return { thread: result.thread, warnings: await syncAccess(guild, raid) };
};

const linkNewThread = async (guild, raid) => {
  const channel = await guild.channels.fetch(raid.channelId).catch(() => null);
  const result = await createRaidThread({ channel, guild, raid });
  if (!result.ok) return [describeThreadFailure(result)];

  Object.assign(raid, { threadId: result.thread.id, threadEnabled: true });
  try {
    await raidRegistry.saveRaid(raid.eventId);
  } catch (error) {
    logger.error(`No se pudo guardar el hilo del raid #${raid.eventId}:`, error);
    Object.assign(raid, { threadId: null, threadEnabled: false });
    await discardThread(result.thread, raid);
    return [SAVE_WARNING];
  }
  return [...await syncAccess(guild, raid), ...await showThreadLink(raid)];
};

const ensureThread = async (guild, raid) => {
  try {
    return await raidRegistry.withRaidLock(
      raid.eventId,
      async () => (raid.threadId ? [] : linkNewThread(guild, raid)),
    );
  } catch (error) {
    logger.error(`Fallo inesperado creando el hilo del raid #${raid.eventId}:`, error);
    return [UNEXPECTED_WARNING];
  }
};

module.exports = { attachThread, discardThread, ensureThread, showThreadLink };
