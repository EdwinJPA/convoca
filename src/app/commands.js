const commands = [
  require('../features/dungeon-decoder/presentation/map.command'),
  require('../features/economy/presentation/balance.command'),
  require('../features/economy/presentation/split.command'),
  require('../features/member-logs/presentation/member-logs.command'),
  require('../features/notifications/presentation/notify.command'),
  require('../features/raids/presentation/raid.command'),
  require('../features/registration/presentation/registration-panel.command'),
  require('../features/registration/presentation/registration-setup.command'),
  require('../features/servers/presentation/status.command'),
  require('../features/setup/presentation/setup.command'),
  require('../features/templates/presentation/template.command'),
  require('../features/utc-clock/presentation/setup-utc.command'),
  require('../features/weapons/presentation/show-all-categories.command'),
  require('../features/weapons/presentation/show-all-weapons.command'),
];

const attachCommands = (client) => {
  for (const command of commands) client.commands.set(command.data.name, command);
};

const getCommandDefinitions = () => commands.map((command) => command.data.toJSON());

module.exports = { commands, attachCommands, getCommandDefinitions };
