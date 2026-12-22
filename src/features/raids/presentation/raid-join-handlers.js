const raidState = require('../domain/raid-state');
const raidRegistry = require('../application/raid-registry');
const { safeDeferUpdate } = require('../../../shared/discord/interaction');
const { getOrLoadRuntime } = require('../application/raid-lifecycle');
const {
  replyGone,
  replyClosed,
  replyJoinRoleRequired,
  joinFailureMessage,
  ephemeralReply,
} = require('./raid-replies');
const { canJoinRaid, getJoinRestrictionReason } = require('../domain/join-policy');
const { afterJoin } = require('../application/raid-notifications');

async function handleJoin(interaction, raidId) {
  await safeDeferUpdate(interaction);
  const runtime = await getOrLoadRuntime({ raidId, messageId: interaction.message?.id, guild: interaction.guild });
  if (!runtime) return replyGone(interaction);
  if (runtime.raid.status !== 'active') return replyClosed(interaction);
  if (!canJoinRaid(runtime.raid, interaction.member)) return replyJoinRoleRequired(interaction, runtime.raid);

  const slotId = interaction.values[0];
  const user = { userId: interaction.user.id, username: interaction.user.username };

  await raidRegistry.withRaidLock(runtime.raidId, async () => {
    if (runtime.raid.status !== 'active') {
      await replyClosed(interaction);
      return;
    }
    const result = raidState.joinSlot(runtime.raid, slotId, user);
    if (!result.ok) {
      const msg = joinFailureMessage(result.reason);
      if (msg) await ephemeralReply(interaction, msg);
      return;
    }
    await afterJoin(runtime, slotId, user, result.freedSlotIds, interaction.guild);
  });
}

async function handleJoinPick(interaction, raidId) {
  const runtime = await getOrLoadRuntime({ raidId, messageId: null, guild: interaction.guild });
  if (!runtime) return interaction.update({ content: 'No se encontró el evento correspondiente.', components: [] });
  if (runtime.raid.status !== 'active') return interaction.update({ content: '🔒 Las inscripciones de este evento ya están cerradas.', components: [] });
  if (!canJoinRaid(runtime.raid, interaction.member)) {
    return interaction.update({
      content: getJoinRestrictionReason(runtime.raid, interaction.member) === 'excluded'
        ? '⛔ No puedes participar en esta actividad porque el líder te excluyó de este contenido.'
        : '⛔ No puedes inscribirte en este raid porque no tienes uno de los roles requeridos.',
      components: [],
    });
  }

  const slotId = interaction.values[0];
  const user = { userId: interaction.user.id, username: interaction.user.username };

  await raidRegistry.withRaidLock(runtime.raidId, async () => {
    if (runtime.raid.status !== 'active') {
      await interaction.update({ content: '🔒 Las inscripciones de este evento ya están cerradas.', components: [] });
      return;
    }
    const result = raidState.joinSlot(runtime.raid, slotId, user);
    if (!result.ok) {
      const msg = joinFailureMessage(result.reason) || 'No se pudo completar la acción.';
      await interaction.update({ content: msg, components: [] });
      return;
    }
    await afterJoin(runtime, slotId, user, result.freedSlotIds, interaction.guild);
    await interaction.update({ content: '✅ ¡Te uniste al raid!', components: [] });
  });
}

module.exports = { handleJoin, handleJoinPick };
