class UserError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UserError';
  }
}

const isUserError = (error) => error instanceof UserError;

module.exports = { UserError, isUserError };
