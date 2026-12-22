const DISCORD_ID_PATTERN = /^\d{17,22}$/;
const DEFAULT_PORT = 3000;

const readValue = (name) => String(process.env[name] ?? '').trim();

const isDev = () => readValue('GUILD_ID') !== '';
const isProd = () => !isDev();
const environmentName = () => (isProd() ? 'PRODUCCIÓN' : 'DESARROLLO');

const readRegistrationGuildIds = () => {
  const ids = readValue('REGISTRATION_COMMAND_GUILD_IDS')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  if (ids.some((id) => !DISCORD_ID_PATTERN.test(id))) {
    throw new Error('REGISTRATION_COMMAND_GUILD_IDS contiene un ID de servidor inválido.');
  }
  return [...new Set(ids)];
};

const loadDiscordConfig = () => {
  const token = readValue('DISCORD_TOKEN') || readValue('TOKEN');
  const clientId = readValue('CLIENT_ID');
  const missing = [
    !token && 'DISCORD_TOKEN',
    !clientId && 'CLIENT_ID',
  ].filter(Boolean);
  if (missing.length > 0) {
    throw new Error(`Faltan variables de entorno obligatorias: ${missing.join(', ')}`);
  }
  return {
    token,
    clientId,
    guildId: readValue('GUILD_ID') || null,
    registrationGuildIds: readRegistrationGuildIds(),
  };
};

const getHttpPort = () => Number(readValue('PORT')) || DEFAULT_PORT;

module.exports = {
  isDev,
  isProd,
  environmentName,
  loadDiscordConfig,
  getHttpPort,
};
