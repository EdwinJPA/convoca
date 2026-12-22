const { wait } = require('../../../shared/async');

const REGION_BASE_URLS = Object.freeze({
  americas: 'https://gameinfo.albiononline.com/api/gameinfo',
  europe: 'https://gameinfo-ams.albiononline.com/api/gameinfo',
  asia: 'https://gameinfo-sgp.albiononline.com/api/gameinfo',
});

class AlbionApiError extends Error {
  constructor(message, code = 'api_error', status = null) {
    super(message);
    this.name = 'AlbionApiError';
    this.code = code;
    this.status = status;
  }
}

const normalizeRegion = (region) => (
  Object.hasOwn(REGION_BASE_URLS, region) ? region : 'americas'
);

const inFlight = new Map();
const cache = new Map();
const queue = [];
let activeRequests = 0;
let nextRequestAt = 0;
const MAX_CONCURRENT = 2;
const BACKGROUND_OPTIONS = Object.freeze({ timeoutMs: 20_000, retries: 2, queueTimeoutMs: 30_000 });
const INTERACTIVE_OPTIONS = Object.freeze({ timeoutMs: 45_000, retries: 3, queueTimeoutMs: 120_000 });
const CACHE_TTLS = [['/players/', 30_000], ['/guilds/', 600_000]];
const DEFAULT_CACHE_TTL_MS = 120_000;
const cacheTtl = (path) => CACHE_TTLS.find(([prefix]) => path.startsWith(prefix))?.[1] ?? DEFAULT_CACHE_TTL_MS;

const runQueued = async (work, queueTimeoutMs) => {
  if (activeRequests >= MAX_CONCURRENT) {
    if (queue.length >= 20) throw new AlbionApiError('Albion está ocupado. Inténtalo en unos minutos.', 'busy');
    await new Promise((resolve, reject) => {
      const entry = { resolve: () => { clearTimeout(timer); resolve(); } };
      const timer = setTimeout(() => {
        const index = queue.indexOf(entry);
        if (index !== -1) queue.splice(index, 1);
        reject(new AlbionApiError('La cola de Albion tardó demasiado. Inténtalo de nuevo.', 'busy'));
      }, queueTimeoutMs);
      queue.push(entry);
    });
  }
  else activeRequests += 1;
  try {
    const delay = Math.max(0, nextRequestAt - Date.now());
    nextRequestAt = Math.max(Date.now(), nextRequestAt) + 250;
    if (delay) await wait(delay);
    return await work();
  } finally {
    if (queue.length) queue.shift().resolve();
    else activeRequests -= 1;
  }
};

const TOO_MANY_REQUESTS = 429;
const MAX_BACKOFF_MS = 8_000;
const MAX_RETRY_AFTER_MS = 30_000;

const createHttpError = ({ status }) => (status === 404
  ? new AlbionApiError('El recurso no existe en Albion.', 'not_found', status)
  : new AlbionApiError(`Albion respondió HTTP ${status}.`, 'http_error', status));

const isRetryable = (error) => {
  if (!(error instanceof AlbionApiError)) return true;
  if (error.code === 'busy') return false;
  return !error.status || error.status >= 500 || error.status === TOO_MANY_REQUESTS;
};

const getRetryDelay = (response, attempt) => {
  if (response?.status !== TOO_MANY_REQUESTS) return Math.min(500 * 2 ** attempt, MAX_BACKOFF_MS);
  const seconds = Number(response.headers?.get?.('retry-after'));
  return seconds > 0 && Number.isFinite(seconds)
    ? Math.min(seconds * 1000, MAX_RETRY_AFTER_MS)
    : 1_500 * (attempt + 1);
};

const requestOnce = async (url, { timeoutMs, queueTimeoutMs }) => {
  const controller = new AbortController();
  let timer;
  let response;
  try {
    response = await runQueued(() => {
      timer = setTimeout(() => controller.abort(), timeoutMs);
      return fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'Convoca-Discord-Bot/1.0' },
        signal: controller.signal,
      });
    }, queueTimeoutMs);
    if (!response.ok) return { response, error: createHttpError(response) };
    const payload = await response.json().catch(() => null);
    return payload && typeof payload === 'object'
      ? { payload }
      : { response, error: new AlbionApiError('Albion devolvió una respuesta inválida.', 'invalid_response') };
  } catch (error) {
    return {
      response,
      error: error?.name === 'AbortError'
        ? new AlbionApiError('Albion tardó demasiado en responder.', 'timeout')
        : error,
    };
  } finally {
    clearTimeout(timer);
  }
};

const describeFinalError = (error, attempts) => {
  if (!(error instanceof AlbionApiError)) {
    return new AlbionApiError(error?.message || 'No se pudo contactar la API de Albion.', 'network_error');
  }
  return error.code === 'timeout'
    ? new AlbionApiError(`Albion no respondió después de ${attempts} intentos. Inténtalo de nuevo más tarde.`, 'timeout')
    : error;
};

const fetchJson = async (region, path, options) => {
  const url = `${REGION_BASE_URLS[normalizeRegion(region)]}${path}`;
  const attempts = options.retries + 1;
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const { payload, response, error } = await requestOnce(url, options);
    if (payload) return payload;
    if (!isRetryable(error)) throw error;
    lastError = error;
    if (attempt < options.retries) await wait(getRetryDelay(response, attempt));
  }
  throw describeFinalError(lastError, attempts);
};

const requestJson = async (region, path, options = {}) => {
  const settings = { ...BACKGROUND_OPTIONS, ...options };
  const key = `${normalizeRegion(region)}:${path}`;
  const existing = cache.get(key);
  if (existing && existing.expiresAt > Date.now()) return existing.payload;
  const flightKey = `${key}:${settings.timeoutMs}:${settings.retries}:${settings.queueTimeoutMs}`;
  if (inFlight.has(flightKey)) return inFlight.get(flightKey);
  const promise = fetchJson(region, path, settings).then((payload) => {
    if (cache.size > 500) cache.clear();
    cache.set(key, { payload, expiresAt: Date.now() + cacheTtl(path) });
    return payload;
  }).finally(() => inFlight.delete(flightKey));
  inFlight.set(flightKey, promise);
  return promise;
};

const value = (object, ...keys) => {
  for (const key of keys) {
    if (object?.[key] !== undefined && object?.[key] !== null) return object[key];
  }
  return null;
};

const isRecord = (item) => item !== null && typeof item === 'object' && !Array.isArray(item);
const isNonemptyText = (item) => typeof item === 'string' && item.trim().length > 0;

const searchResults = (payload, key, alternateKey, label) => {
  const entries = value(payload, key, alternateKey);
  if (!isRecord(payload) || !Array.isArray(entries)
    || entries.some((entry) => !isRecord(entry)
      || !isNonemptyText(value(entry, 'Id', 'id'))
      || !isNonemptyText(value(entry, 'Name', 'name')))) {
    throw new AlbionApiError(`Albion devolvió una búsqueda de ${label} incompleta o inválida.`, 'invalid_response');
  }
  return entries;
};

const normalizePlayer = (raw) => ({
  id: String(value(raw, 'Id', 'id') || ''),
  name: String(value(raw, 'Name', 'name') || ''),
  guildId: value(raw, 'GuildId', 'guildId') ? String(value(raw, 'GuildId', 'guildId')) : null,
  guildName: value(raw, 'GuildName', 'guildName') ? String(value(raw, 'GuildName', 'guildName')) : null,
  allianceId: value(raw, 'AllianceId', 'allianceId') ? String(value(raw, 'AllianceId', 'allianceId')) : null,
  allianceName: value(raw, 'AllianceName', 'allianceName') ? String(value(raw, 'AllianceName', 'allianceName')) : null,
  allianceTag: value(raw, 'AllianceTag', 'allianceTag') ? String(value(raw, 'AllianceTag', 'allianceTag')) : '',
});

const exactName = (left, right) => String(left || '').localeCompare(String(right || ''), 'en', { sensitivity: 'accent' }) === 0;

const getPlayer = async (region, playerId, options = BACKGROUND_OPTIONS) => {
  const raw = await requestJson(region, `/players/${encodeURIComponent(playerId)}`, options);
  const player = normalizePlayer(raw);
  if (!player.id || player.id !== String(playerId) || !player.name
    || !['GuildId', 'guildId'].some((key) => Object.hasOwn(raw, key))
    || (!player.guildId && player.guildName)) {
    throw new AlbionApiError('La ficha del personaje está incompleta.', 'invalid_response');
  }
  return player;
};

const findPlayerByName = async (region, playerName) => {
  const name = String(playerName || '').trim();
  if (!name || name.length > 100) throw new AlbionApiError('Escribe un nombre de personaje válido.', 'invalid_name');
  const payload = await requestJson(region, `/search?q=${encodeURIComponent(name)}`, INTERACTIVE_OPTIONS);
  const players = searchResults(payload, 'players', 'Players', 'personajes');
  const match = players.find((player) => exactName(value(player, 'Name', 'name'), name));
  if (!match) throw new AlbionApiError(`No se encontró el personaje exacto **${name}** en esa región.`, 'player_not_found');
  const playerId = value(match, 'Id', 'id');
  if (!playerId) throw new AlbionApiError('Albion no devolvió el ID del personaje.', 'invalid_response');
  return getPlayer(region, playerId, INTERACTIVE_OPTIONS);
};

const getGuild = async (region, guildId, options = BACKGROUND_OPTIONS) => {
  if (!isNonemptyText(guildId)) throw new AlbionApiError('Albion no devolvió un ID de gremio válido.', 'invalid_response');
  const raw = await requestJson(region, `/guilds/${encodeURIComponent(guildId)}`, options);
  if (!isRecord(raw) || !isNonemptyText(value(raw, 'Id', 'id'))
    || value(raw, 'Id', 'id') !== guildId || !isNonemptyText(value(raw, 'Name', 'name'))) {
    throw new AlbionApiError('La ficha del gremio está incompleta o no corresponde al gremio solicitado.', 'invalid_response');
  }
  return raw;
};

const findGuildByName = async (region, guildName) => {
  const name = String(guildName || '').trim();
  if (!name || name.length > 100) throw new AlbionApiError('Escribe un nombre de gremio válido.', 'invalid_name');
  const payload = await requestJson(region, `/search?q=${encodeURIComponent(name)}`, INTERACTIVE_OPTIONS);
  const guilds = searchResults(payload, 'guilds', 'Guilds', 'gremios');
  const match = guilds.find((guild) => exactName(value(guild, 'Name', 'name'), name));
  if (!match) throw new AlbionApiError(`No se encontró el gremio exacto **${name}** en esa región.`, 'guild_not_found');
  const guildId = value(match, 'Id', 'id');
  const raw = await getGuild(region, guildId, INTERACTIVE_OPTIONS);
  return {
    id: value(raw, 'Id', 'id'),
    name: value(raw, 'Name', 'name'),
    allianceId: value(raw, 'AllianceId', 'allianceId') ? String(value(raw, 'AllianceId', 'allianceId')) : null,
    allianceName: value(raw, 'AllianceName', 'allianceName') ? String(value(raw, 'AllianceName', 'allianceName')) : null,
    allianceTag: value(raw, 'AllianceTag', 'allianceTag') ? String(value(raw, 'AllianceTag', 'allianceTag')) : '',
  };
};

module.exports = {
  AlbionApiError,
  REGION_BASE_URLS,
  findGuildByName,
  findPlayerByName,
  getGuild,
  getPlayer,
  requestJson,
};
