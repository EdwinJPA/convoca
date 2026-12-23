const { parseMinutes } = require('../../../shared/time');

const shouldNotifyRolesByDefault = (roleIds) => Array.isArray(roleIds) && roleIds.length > 0;

const isHttpUrl = (value) => {
  if (!value) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

const parseYesNo = (value) => {
  const normalized = String(value || '').trim().toLowerCase();
  if (['sí', 'si', 's', 'yes', 'y', 'true', '1'].includes(normalized)) return true;
  if (['no', 'n', 'false', '0'].includes(normalized)) return false;
  return null;
};

const hasSameReminder = (previous, reminder, eventTimestamp) => previous?.reminder === reminder
  && previous.eventTimestamp === eventTimestamp;

const validateReminder = (reminder, eventTimestamp, previous = null) => {
  if (!reminder) return null;
  if (hasSameReminder(previous, reminder, eventTimestamp)) return reminder;
  const delay = parseMinutes(reminder);
  const untilEvent = eventTimestamp * 1000 - Date.now();
  if (delay >= untilEvent) throw new Error('El recordatorio debe programarse antes de la hora del evento.');
  return reminder;
};

module.exports = { shouldNotifyRolesByDefault, isHttpUrl, hasSameReminder, validateReminder, parseYesNo };
