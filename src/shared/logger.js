const LEVELS = Object.freeze({ debug: 10, info: 20, warn: 30, error: 40, silent: 100 });
const DEFAULT_LEVEL = 'info';

const isEnabled = (level) => {
  const configured = String(process.env.LOG_LEVEL ?? '').trim().toLowerCase();
  return LEVELS[level] >= (LEVELS[configured] ?? LEVELS[DEFAULT_LEVEL]);
};

const write = (level, scope, message, details) => {
  if (!isEnabled(level)) return;
  const line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} [${scope}] ${message}`;
  const print = LEVELS[level] >= LEVELS.warn ? console.error : console.log;
  print(line, ...details);
};

const createLogger = (scope) => Object.freeze({
  debug: (message, ...details) => write('debug', scope, message, details),
  info: (message, ...details) => write('info', scope, message, details),
  warn: (message, ...details) => write('warn', scope, message, details),
  error: (message, ...details) => write('error', scope, message, details),
});

module.exports = { createLogger };
