const { autocomplete } = require('./raid-autocomplete');
const { executeCloseSubcommand } = require('./raid-close');
const { data } = require('./raid-command-definition');
const { executeCreateSubcommand } = require('./raid-create');
const { executeEditSubcommand } = require('./raid-edit');
const { executeKickSubcommand } = require('./raid-kick');

const subcommands = {
  create: executeCreateSubcommand,
  kick: executeKickSubcommand,
  edit: executeEditSubcommand,
  close: executeCloseSubcommand,
};

const execute = (interaction) => subcommands[interaction.options.getSubcommand()](interaction);

module.exports = { data, autocomplete, execute };
