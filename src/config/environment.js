const isDev = () => String(process.env.GUILD_ID ?? '').trim() !== '';

const isProd = () => !isDev();

const environmentName = () => (isProd() ? 'PRODUCCIÓN' : 'DESARROLLO');

module.exports = { isDev, isProd, environmentName };
