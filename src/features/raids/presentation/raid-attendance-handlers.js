const raidState = require('../domain/raid-state');
const raidRegistry = require('../application/raid-registry');
const { renderAttendanceRows, ATTENDANCE_PAGE_SIZE } = require('../rendering/raid-panel-renderer');
const { renderThreadDeleteRow } = require('../rendering/raid-component-renderer');
const { getOrLoadRuntime } = require('../application/raid-lifecycle');
const { replyGone, ephemeralReply } = require('./raid-replies');

function attendancePanelPayload(runtime, requestedPage = 0) {
  const roster = raidState.raidRoster(runtime.raid);
  if (roster.length === 0) return null;
  const absentIds = raidState.getAbsentIds(runtime.raid);
  const absentCount = roster.filter(({ userId }) => absentIds.has(userId)).length;
  const pageCount = Math.max(1, Math.ceil(roster.length / ATTENDANCE_PAGE_SIZE));
  const page = Math.min(Math.max(0, Number(requestedPage) || 0), pageCount - 1);

  const lines = [
    `Marca a quienes **NO** asistieron al raid **#${runtime.raidId}**. ` +
      'Los que dejes sin marcar cuentan como que sí participaron.',
    `Ahora mismo: **${roster.length - absentCount}** asistieron · **${absentCount}** no asistieron.`,
  ];
  if (pageCount > 1) lines.push(`Página **${page + 1}/${pageCount}** · los cambios se guardan página por página.`);

  return {
    content: lines.join('\n'),
    components: renderAttendanceRows(runtime.raid, roster, absentIds, page),
  };
}

async function handleAttendanceOpen(interaction, raidId) {
  const runtime = await getOrLoadRuntime({ raidId, messageId: interaction.message?.id, guild: interaction.guild });
  if (!runtime) return replyGone(interaction);
  if (runtime.raid.status === 'active') {
    return ephemeralReply(interaction, 'La asistencia se habilita al iniciar el evento y cerrar las inscripciones.');
  }
  if (!raidState.canManageRaid(runtime.raid, interaction.member)) {
    return ephemeralReply(interaction, 'Solo el líder del raid o un administrador puede registrar la asistencia.');
  }

  const panel = attendancePanelPayload(runtime);
  if (!panel) {
    return ephemeralReply(interaction, 'Este raid no tuvo participantes, no hay asistencia que registrar.');
  }
  await ephemeralReply(interaction, panel);
}

async function handleAttendancePick(interaction, raidId, extra) {
  const runtime = await getOrLoadRuntime({ raidId, messageId: null, guild: interaction.guild });
  if (!runtime) {
    return interaction.update({ content: 'No se encontró el evento correspondiente.', components: [] });
  }
  if (runtime.raid.status === 'active') {
    return interaction.update({ content: 'La asistencia todavía no está habilitada.', components: [] });
  }
  if (!raidState.canManageRaid(runtime.raid, interaction.member)) {
    return interaction.update({
      content: 'Solo el líder del raid o un administrador puede registrar la asistencia.',
      components: [],
    });
  }

  const page = Number.parseInt(extra, 10) || 0;

  await raidRegistry.withRaidLock(runtime.raidId, async () => {
    const roster = raidState.raidRoster(runtime.raid);
    if (roster.length === 0) return;
    const pageUserIds = roster
      .slice(page * ATTENDANCE_PAGE_SIZE, (page + 1) * ATTENDANCE_PAGE_SIZE)
      .map((r) => r.userId);

    raidState.applyAbsenceSelection(runtime.raid, {
      pageUserIds,
      selectedUserIds: interaction.values,
      actorId: interaction.user.id,
    });

    await raidRegistry.saveRaid(runtime.raidId);
    await raidRegistry.renderAndEdit(runtime.raidId);
  });

  const panel = attendancePanelPayload(runtime, page);
  await interaction.update(
    panel || { content: 'Este raid no tuvo participantes, no hay asistencia que registrar.', components: [] }
  );
}

async function handleAttendancePage(interaction, raidId, extra) {
  const runtime = await getOrLoadRuntime({ raidId, messageId: null, guild: interaction.guild });
  if (!runtime) return interaction.update({ content: 'No se encontró el evento correspondiente.', components: [] });
  if (runtime.raid.status === 'active') {
    return interaction.update({ content: 'La asistencia todavía no está habilitada.', components: [] });
  }
  if (!raidState.canManageRaid(runtime.raid, interaction.member)) {
    return interaction.update({
      content: 'Solo el líder del raid o un administrador puede registrar la asistencia.',
      components: [],
    });
  }
  const panel = attendancePanelPayload(runtime, Number(extra));
  return interaction.update(
    panel || { content: 'Este raid no tuvo participantes, no hay asistencia que registrar.', components: [] }
  );
}

async function handleAttendanceDone(interaction, raidId) {
  const runtime = await getOrLoadRuntime({ raidId, messageId: null, guild: interaction.guild });
  if (!runtime) {
    return interaction.update({ content: 'No se encontró el evento correspondiente.', components: [] });
  }
  if (runtime.raid.status === 'active') {
    return interaction.update({ content: 'La asistencia todavía no está habilitada.', components: [] });
  }
  const { attended, absent } = raidState.attendanceReport(runtime.raid);
  const threadRow = runtime.raid.status === 'closed' ? renderThreadDeleteRow(runtime.raid) : null;
  const summary =
    `📋 Asistencia del raid **#${runtime.raidId}** registrada: ` +
    `**${attended.length}** asistieron · **${absent.length}** no asistieron. ` +
    'Ya se ve en el mensaje del raid.';

  await interaction.update({
    content: threadRow
      ? `${summary}\n\n💬 El hilo privado sigue abierto. Bórralo si ya no hace falta; ` +
        'si prefieres conservarlo, ignora este botón: el hilo no se borra solo y ' +
        'lo tienes también en el mensaje del raid.'
      : summary,
    components: threadRow ? [threadRow] : [],
  });
}

module.exports = {
  attendancePanelPayload,
  handleAttendanceOpen,
  handleAttendancePick,
  handleAttendancePage,
  handleAttendanceDone,
};
