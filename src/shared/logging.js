const { createLogger } = require('./logger');

const describe = (error) => error?.message || String(error);

const createErrorLogger = (scope) => {
  const logger = createLogger(scope);
  return (context, error) => logger.error(`${context}: (${error?.code || 'unknown'}) ${describe(error)}`);
};

module.exports = {
  logDiscordError: createErrorLogger('discord'),
  logDatabaseError: createErrorLogger('database'),
  logInteractionError: createErrorLogger('interaction'),
};
