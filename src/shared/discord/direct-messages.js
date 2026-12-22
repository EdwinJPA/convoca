const { wait } = require('../async');

const DELAY_BETWEEN_MESSAGES_MS = 250;

const sendDirectMessages = async (recipients, payload) => {
  const summary = { sent: 0, failed: 0 };
  for (const recipient of recipients) {
    try {
      await recipient.send(payload);
      summary.sent += 1;
    } catch {
      summary.failed += 1;
    }
    await wait(DELAY_BETWEEN_MESSAGES_MS);
  }
  return summary;
};

module.exports = { sendDirectMessages };
