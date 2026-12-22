const { ChannelType, PermissionFlagsBits } = require('discord.js');
const { logDiscordError } = require('../../../shared/logging');

const AUTO_ARCHIVE_MINUTES = 1440;
const THREAD_NAME_MAX = 100;

const REQUIRED_PERMISSIONS = [
  [PermissionFlagsBits.ViewChannel, 'Ver canal'],
  [PermissionFlagsBits.CreatePrivateThreads, 'Crear hilos privados'],
  [PermissionFlagsBits.SendMessagesInThreads, 'Enviar mensajes en hilos'],
  [PermissionFlagsBits.ManageThreads, 'Gestionar hilos'],
];

const syncQueues = new Map();

function enqueue(key, fn) {
  const tail = syncQueues.get(key) || Promise.resolve();
  const run = tail.then(fn, fn);
  const guarded = run.catch(() => {});
  syncQueues.set(key, guarded);
  guarded.then(() => {
    if (syncQueues.get(key) === guarded) syncQueues.delete(key);
  });
  return run;
}

function collectAllowedMemberIds(raid) {
  const ids = new Set();
  if (raid?.leaderId) ids.add(raid.leaderId);

  for (const slot of raid?.slots || []) {
    for (const user of slot?.users || []) {
      if (user?.userId) ids.add(user.userId);
    }
  }

  for (const looter of raid?.looters?.users || []) {
    if (looter?.userId) ids.add(looter.userId);
  }

  return ids;
}

function buildThreadName(raid) {
  const suffix = raid?.eventId ? ` · #${raid.eventId}` : '';
  const title = String(raid?.title || '').trim() || 'Raid';
  return `${title.slice(0, THREAD_NAME_MAX - suffix.length)}${suffix}`;
}

function missingThreadPermissions(channel, guild) {
  const me = guild?.members?.me;
  if (!me || typeof channel?.permissionsFor !== 'function') return [];

  const perms = channel.permissionsFor(me);
  if (!perms || typeof perms.has !== 'function') return [];

  return REQUIRED_PERMISSIONS.filter(([flag]) => !perms.has(flag)).map(([, label]) => label);
}

async function fetchThread(guild, threadId) {
  if (!guild || !threadId) return null;
  try {
    const channel = await guild.channels.fetch(threadId);
    return channel && typeof channel.isThread === 'function' && channel.isThread() ? channel : null;
  } catch (error) {
    if (error?.code !== 10003) {
      logDiscordError(`raidThread.fetchThread: no se pudo obtener el hilo ${threadId}`, error);
    }
    return null;
  }
}

async function createRaidThread({ channel, guild, raid }) {
  if (typeof channel?.threads?.create !== 'function') {
    return { ok: false, reason: 'unsupported_channel' };
  }

  const missing = missingThreadPermissions(channel, guild);
  if (missing.length > 0) return { ok: false, reason: 'missing_permissions', missing };

  let thread;
  try {
    thread = await channel.threads.create({
      name: buildThreadName(raid),
      type: ChannelType.PrivateThread,
      invitable: false,
      autoArchiveDuration: AUTO_ARCHIVE_MINUTES,
      reason: `Hilo privado del raid #${raid?.eventId}`,
    });
  } catch (error) {
    logDiscordError('raidThread.createRaidThread: Discord rechazó la creación del hilo', error);
    return { ok: false, reason: 'api_error' };
  }

  try {
    await thread.send({
      content:
        `💬 Hilo privado del raid **#${raid?.eventId}**.\n` +
        'Solo pueden verlo y escribir aquí quienes estén anotados en el embed ' +
        '(participantes y looters) y el líder de la actividad.\n' +
        'El hilo no se borra solo al finalizar el evento: se queda aquí hasta ' +
        'que el líder lo elimine con el botón «Eliminar hilo» del mensaje del raid.',
    });
  } catch (error) {
    logDiscordError('raidThread.createRaidThread: no se pudo enviar el mensaje inicial', error);
  }

  return { ok: true, thread };
}

async function syncRaidThread(guild, raid) {
  if (!raid?.threadId) return { ok: false, reason: 'no_thread' };

  return enqueue(raid.eventId || raid.threadId, async () => {
    const thread = await fetchThread(guild, raid.threadId);
    if (!thread) return { ok: false, reason: 'gone' };

    if (thread.archived) {
      try {
        await thread.setArchived(false, `Raid #${raid.eventId} sigue activo`);
      } catch (error) {
        logDiscordError(`raidThread.syncRaidThread: no se pudo desarchivar el hilo del raid #${raid.eventId}`, error);
        return { ok: false, reason: 'archived' };
      }
    }

    let current;
    try {
      current = await thread.members.fetch();
    } catch (error) {
      logDiscordError(`raidThread.syncRaidThread: no se pudieron leer los miembros del hilo del raid #${raid.eventId}`, error);
      return { ok: false, reason: 'members_unavailable' };
    }

    const allowed = collectAllowedMemberIds(raid);
    const botId = guild?.client?.user?.id;
    const added = [];
    const removed = [];

    for (const userId of allowed) {
      if (current.has(userId)) continue;
      try {
        await thread.members.add(userId);
        added.push(userId);
      } catch (error) {
        logDiscordError(`raidThread.syncRaidThread: no se pudo añadir a ${userId} al hilo del raid #${raid.eventId}`, error);
      }
    }

    for (const userId of current.keys()) {
      if (userId === botId || allowed.has(userId)) continue;
      try {
        await thread.members.remove(userId);
        removed.push(userId);
      } catch (error) {
        logDiscordError(`raidThread.syncRaidThread: no se pudo sacar a ${userId} del hilo del raid #${raid.eventId}`, error);
      }
    }

    return { ok: true, added, removed };
  });
}

async function deleteRaidThread(guild, threadId, raidId) {
  if (!threadId) return { ok: true, reason: 'no_thread' };

  const thread = await fetchThread(guild, threadId);
  if (!thread) return { ok: true, reason: 'already_gone' };

  try {
    await thread.delete(`Hilo borrado a petición del líder del raid #${raidId}`);
    return { ok: true };
  } catch (error) {
    logDiscordError(`raidThread.deleteRaidThread: no se pudo borrar el hilo del raid #${raidId}`, error);
    return { ok: false, reason: 'api_error' };
  }
}

function describeThreadFailure(result) {
  switch (result?.reason) {
    case 'missing_permissions':
      return `no se creó el hilo privado: al bot le faltan permisos en el canal (${(result.missing || []).join(', ')})`;
    case 'unsupported_channel':
      return 'no se creó el hilo privado: este canal no admite hilos';
    default:
      return 'no se creó el hilo privado: Discord rechazó la creación';
  }
}

module.exports = {
  AUTO_ARCHIVE_MINUTES,
  THREAD_NAME_MAX,
  collectAllowedMemberIds,
  buildThreadName,
  missingThreadPermissions,
  createRaidThread,
  syncRaidThread,
  deleteRaidThread,
  describeThreadFailure,
};
