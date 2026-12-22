const { buildRaidMessagePayload } = require('../rendering/raid-message');

const byRaidId = new Map();
const byMessageId = new Map();
const locks = new Map();

function register(runtime) {
  byRaidId.set(runtime.raidId, runtime);
  if (runtime.message?.id) byMessageId.set(runtime.message.id, runtime.raidId);
}

function unregister(raidId) {
  const entry = byRaidId.get(raidId);
  if (entry?.message?.id) byMessageId.delete(entry.message.id);
  byRaidId.delete(raidId);
  locks.delete(raidId);
}

function getByRaidId(raidId) {
  return byRaidId.get(raidId) || null;
}

function getByMessageId(messageId) {
  const raidId = byMessageId.get(messageId);
  return raidId ? byRaidId.get(raidId) || null : null;
}

function setMessage(raidId, message) {
  const entry = byRaidId.get(raidId);
  if (!entry) return;
  entry.message = message;
  if (message?.id) byMessageId.set(message.id, raidId);
}

function withRaidLock(raidId, fn) {
  const tail = locks.get(raidId) || Promise.resolve();
  const result = tail.then(fn, fn);
  locks.set(raidId, result.catch(() => {}));
  return result;
}

async function renderAndEdit(raidId) {
  const entry = byRaidId.get(raidId);
  if (!entry || !entry.message) return;

  if (entry._editing) {
    entry._dirty = true;
    return entry._editing;
  }

  const run = (async () => {
    try {
      do {
        entry._dirty = false;
        entry.message = await entry.message.edit(
          buildRaidMessagePayload(entry.raid, entry.raid, entry.message),
        );
      } while (entry._dirty);
      return true;
    } catch (error) {
      console.error(`[ERROR] raidRegistry.renderAndEdit: fallo al editar el mensaje del raid #${raidId}:`, error);
      return false;
    }
  })();
  entry._editing = run;
  try {
    await run;
  } finally {
    if (entry._editing === run) entry._editing = null;
  }
  return run;
}

async function saveRaid(raidId) {
  const entry = byRaidId.get(raidId);
  if (!entry) return;

  if (entry._saving) {
    entry._saveDirty = true;
    return entry._saving;
  }

  const run = (async () => {
    try {
      do {
        entry._saveDirty = false;
        await entry.raid.save();
      } while (entry._saveDirty);
    } finally {
      entry._saving = null;
    }
  })();

  entry._saving = run;
  return run;
}

async function flushAll() {
  const raidIds = Array.from(byRaidId.keys());
  const results = await Promise.allSettled(raidIds.map((raidId) => saveRaid(raidId)));
  const failures = results.filter((result) => result.status === 'rejected');
  if (failures.length > 0) {
    throw new AggregateError(
      failures.map((result) => result.reason),
      `No se pudieron guardar ${failures.length} raid(s) durante el cierre`
    );
  }
}

function persistRaid(raidId) {
  if (!byRaidId.has(raidId)) return;
  setImmediate(() => {
    saveRaid(raidId).catch((e) => {
      console.error(`[WARN] raidRegistry.persistRaid: error guardando raid #${raidId}:`, e);
    });
  });
}

module.exports = {
  register,
  unregister,
  getByRaidId,
  getByMessageId,
  setMessage,
  withRaidLock,
  renderAndEdit,
  saveRaid,
  persistRaid,
  flushAll,
};
