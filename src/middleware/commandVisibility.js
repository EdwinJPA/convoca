const { isOwner } = require('./ownerCheck');

const shouldShowCommand = async (interaction, commandType) => {
  try {
    switch (commandType) {
      case 'owner':
        return await isOwner(interaction);
      
      case 'admin':
        if (!interaction.guild || !interaction.member) {
          return false;
        }
        return interaction.member.permissions.has('Administrator');
      
      default:
        return true;
    }
  } catch (error) {
    console.error('[ERROR] Error en shouldShowCommand:', error);
    return false;
  }
};

const shouldShowOwnerCommand = async (interaction) => {
  return await shouldShowCommand(interaction, 'owner');
};

const shouldShowAdminCommand = async (interaction) => {
  return await shouldShowCommand(interaction, 'admin');
};

module.exports = {
  shouldShowCommand,
  shouldShowOwnerCommand,
  shouldShowAdminCommand
};
