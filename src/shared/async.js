const wait = (milliseconds) => new Promise((resolve) => { setTimeout(resolve, milliseconds); });

const withTimeout = (promise, message, timeoutMs) => {
  let timer;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

module.exports = { wait, withTimeout };
