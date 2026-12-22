const raidState = require('../domain/raid-state');
const raidRegistry = require('../application/raid-registry');
const { renderWaitlistSelect } = require('../rendering/raid-panel-renderer');
const { getOrLoadRuntime } = require('../application/raid-lifecycle');
const { replyGone, replyClosed, ephemeralReply } = require('./raid-replies');
const { canJoinRaid, getJoinRestrictionReason } = require('../domain/join-policy');
const {
  afterJoin,
  notifyPromotedUser,
  sendBuildDm,
  summarizeWeaponLabels,
} = require('../application/raid-notifications');

async function handleWaitlistOpen(interaction, raidId, requestedPage = 0) {
  const runtime = await getOrLoadRuntime({ raidId, messageId: interaction.message?.id, guild: interaction.guild });
  if (!runtime) return replyGone(interaction);
  if (runtime.raid.status !== 'active') return replyClosed(interaction);

  const weapons = raidState.waitlistWeaponChoices(runtime.raid);
  const pageCount = Math.max(1, Math.ceil(weapons.length / 25));
  const page = Math.min(Math.max(0, Number(requestedPage) || 0), pageCount - 1);
  const rows = renderWaitlistSelect(runtime.raid, runtime.raid, page);
  if (rows.length === 0) return ephemeralReply(interaction, 'No hay armas configuradas en este raid.');
  const payload = {
    content: weapons.length > 25
      ? `Selecciona la(s) arma(s) para las que quieres esperar cupo. Página **${page + 1}/${pageCount}** · ${weapons.length} armas únicas.`
      : 'Selecciona la(s) arma(s) para las que quieres esperar cupo:',
    components: rows,
  };
  if ((interaction.customId || '').startsWith('raid:waitpage:')) {
    await interaction.update(payload);
  } else {
    await ephemeralReply(interaction, payload);
  }
}

async function handleWaitlistPick(interaction, raidId) {
  const runtime = await getOrLoadRuntime({ raidId, messageId: null, guild: interaction.guild });
  if (!runtime) return interaction.update({ content: 'No se encontró el evento correspondiente.', components: [] });
  if (runtime.raid.status !== 'active') return interaction.update({ content: '🔒 Las inscripciones de este evento ya están cerradas.', components: [] });
  if (!canJoinRaid(runtime.raid, interaction.member)) {
    return interaction.update({
      content: getJoinRestrictionReason(runtime.raid, interaction.member) === 'excluded'
        ? '⛔ No puedes participar en esta actividad porque el líder te excluyó de este contenido.'
        : '⛔ No puedes anotarte en la lista de espera porque no tienes uno de los roles requeridos.',
      components: [],
    });
  }

  const slotIds = raidState.expandWaitlistSlotIds(runtime.raid, interaction.values);
  const user = { userId: interaction.user.id, username: interaction.user.username };

  if (slotIds.length === 0) {
    return interaction.update({
      content: 'La selección ya no corresponde a un arma activa del raid. Abre de nuevo la lista de espera.',
      components: [],
    });
  }

  await raidRegistry.withRaidLock(runtime.raidId, async () => {
    if (runtime.raid.status !== 'active') {
      await interaction.update({ content: '🔒 Las inscripciones de este evento ya están cerradas.', components: [] });
      return;
    }
    const preferred = new Set(slotIds);
    const directSlot = raidState.availableSlots(runtime.raid)
      .find((slot) => preferred.has(slot.slotId))?.slotId;

    if (directSlot) {
      const result = raidState.joinSlot(runtime.raid, directSlot, user);
      if (result.ok) {
        await afterJoin(runtime, directSlot, user, result.freedSlotIds, interaction.guild);
        await interaction.update({ content: '✅ Te uniste directamente: ya había cupo disponible.', components: [] });
        return;
      }
    }

    const waiting = raidState.addToWaitlist(runtime.raid, user, slotIds);
    const promoted = waiting.freedSlotIds?.length
      ? raidState.promoteFromWaitlist(runtime.raid, waiting.freedSlotIds)
      : [];
    await raidRegistry.saveRaid(runtime.raidId);
    await raidRegistry.renderAndEdit(runtime.raidId);
    const selfPromotion = promoted.find((promotion) => promotion.userId === user.userId);
    for (const promotion of promoted) {
      if (promotion.userId !== user.userId) notifyPromotedUser(promotion, runtime, interaction.guild);
    }
    if (selfPromotion) {
      sendBuildDm(runtime, selfPromotion.slotId, user);
      await interaction.update({
        content: `✅ Te uniste directamente a **${selfPromotion.weaponLabel}**: tu cambio dejó disponible una plaza compatible.`,
        components: [],
      });
      return;
    }
    const labels = raidState.waitlistPreferenceLabels(runtime.raid, { slotIds });
    const labelSummary = summarizeWeaponLabels(labels);
    await interaction.update({
      content: `🕒 Te agregamos a la lista de espera para **${labelSummary}**. Te avisaremos por DM si se libera un cupo compatible.`,
      components: [],
    });
  });
}

module.exports = { handleWaitlistOpen, handleWaitlistPick };
