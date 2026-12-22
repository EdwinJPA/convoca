const { Cron } = require('croner');
const { createLogger } = require('../../../shared/logger');
const registration = require('./registration-service');

const logger = createLogger('registration');
const DAILY_CHECK_TIME = '0 1 * * *';
const DAILY_CHECK_TIMEZONE = 'America/Bogota';

let dailyJob = null;
let runningCheck = null;

const checkRegistrations = async (client) => {
  try {
    const checked = await registration.sweepAllRegistrations(client);
    logger.info(`Revisión diaria completada: ${checked} registro(s) revisados sin error`);
    return checked;
  } catch (error) {
    logger.warn('No se pudo completar la revisión diaria:', error?.message);
    return 0;
  } finally {
    runningCheck = null;
  }
};

const runDailyRegistrationCheck = (client) => {
  runningCheck ??= checkRegistrations(client);
  return runningCheck;
};

const startDailyRegistrationCheck = (client) => {
  dailyJob ??= new Cron(
    DAILY_CHECK_TIME,
    { timezone: DAILY_CHECK_TIMEZONE },
    () => runDailyRegistrationCheck(client),
  );
  return dailyJob;
};

const stopDailyRegistrationCheck = () => {
  dailyJob?.stop();
  dailyJob = null;
};

module.exports = { runDailyRegistrationCheck, startDailyRegistrationCheck, stopDailyRegistrationCheck };
