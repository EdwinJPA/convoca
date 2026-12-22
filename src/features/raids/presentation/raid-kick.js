const { MessageFlags } = require('discord.js');
const { createLogger } = require('../../../shared/logger');
const { UserError, isUserError } = require('../../../shared/user-error');
const { getOrLoadRuntime } = require('../application/raid-lifecycle');
const { notifyPromotedUser, notifyRaidLeader } = require('../application/raid-notifications');
const raidRegistry = require('../application/raid-registry');
const { scheduleThreadSync, scheduleVoiceSync } = require('../application/raid-sync-scheduler');
const { canManageRaid, kickUser, promoteFromWaitlist } = require('../domain/raid-state');

const logger = createLogger('raids');

const assertOpen = (raid, raidId) => {
  if (raid.status !== 'active') throw new UserError(`🔒 Las inscripciones del raid **#${raidId}** ya están cerradas.`);
};

const findRaid = async ({ guild, member, options }) => {
  const raidId = options.getString('raid_id').toUpperCase().trim();
  const runtime = await getOrLoadRuntime({ raidId, guild });
  if (!runtime) {
    throw new UserError(`No se encontró ningún raid con el ID **${raidId}**. Verifica el ID en el footer del embed del raid.`);
  }
  assertOpen(runtime.raid, raidId);
  if (!canManageRaid(runtime.raid, member)) {
    throw new UserError('Solo el líder del raid puede expulsar participantes.');
  }
  return runtime;
};

const removeParticipant = ({ raid, raidId }, user) => raidRegistry.withRaidLock(raidId, async () => {
  assertOpen(raid, raidId);
  const { wasInSlot, wasLooter, freedSlotIds } = kickUser(raid, user.id);
  if (!wasInSlot && !wasLooter) throw new UserError(`**${user.username}** no está en este raid.`);
  const promoted = promoteFromWaitlist(raid, freedSlotIds);
  try {
    await raidRegistry.saveRaid(raidId);
  } catch (error) {
    logger.error(`No se pudo guardar la expulsión en el raid #${raidId}:`, error);
    raidRegistry.unregister(raidId);
    throw new UserError('❌ No se pudo guardar la expulsión. Inténtalo de nuevo.');
  }
  await raidRegistry.renderAndEdit(raidId);
  return { promoted, leavesVacancy: wasInSlot && promoted.length === 0 };
});

const notifyKicked = async (user, raidId) => {
  try {
    await user.send({ content: `El líder te ha retirado del raid **#${raidId}**.` });
  } catch (error) {
    logger.debug(`No se pudo avisar a ${user.id}: ${error?.message}`);
  }
};

const kick = async (interaction) => {
  const user = interaction.options.getUser('usuario');
  const runtime = await findRaid(interaction);
  const { raid, raidId } = runtime;
  const { promoted, leavesVacancy } = await removeParticipant(runtime, user);

  const [firstPromoted] = promoted;
  const promotion = firstPromoted ? ` <@${firstPromoted.userId}> ha sido promovido desde la lista de espera.` : '';
  await interaction.editReply({
    content: `✅ **${user.username}** ha sido expulsado del raid **#${raidId}**.${promotion}`,
  });

  scheduleThreadSync(raidId, interaction);
  scheduleVoiceSync(raidId, interaction);
  for (const entry of promoted) notifyPromotedUser(entry, runtime, interaction.guild);
  if (leavesVacancy) {
    notifyRaidLeader(raid, interaction.guild, `⚠️ **${user.username}** ha sido expulsado del raid **#${raidId}** y se ha liberado un slot.`);
  }
  await notifyKicked(user, raidId);
};

async function executeKickSubcommand(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    await kick(interaction);
  } catch (error) {
    if (!isUserError(error)) throw error;
    await interaction.editReply({ content: error.message });
  }
}

module.exports = { executeKickSubcommand };
