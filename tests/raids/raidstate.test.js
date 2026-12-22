const assert = require('assert');
const { test } = require('node:test');
const {
  buildInitialState,
  joinSlot,
  setCannotGo,
  addToWaitlist,
  promoteFromWaitlist,
  availableSlots,
  groupOccupancy,
  isRaidFull,
  countActiveParticipants,
  joinLooter,
  leaveLooter,
  toggleCannotGo,
  kickUser,
} = require('../../src/features/raids/domain/raid-state');

test('las reglas de plazas, espera y looters se cumplen', () => {
  function makeTemplate(unitsPerItem) {
    return {
      weapons: {
        group_1: {
          displayName: 'DPS',
          defaultEmoji: '123',
          max_players: 3,
          data: [
            { name: 'Daga doble', label: 'Daga doble (Build A)', units: unitsPerItem, emoji: '1', url: 'https://a' },
            { name: 'Daga doble', label: 'Daga doble (Build B)', units: unitsPerItem, emoji: '1', url: 'https://b' },
            { name: 'Daga doble', label: 'Daga doble (Build C)', units: unitsPerItem, emoji: '1', url: 'https://c' },
          ],
        },
      },
    };
  }

  function u(id) {
    return { userId: id, username: `user-${id}` };
  }

  function run(unitsPerItem) {
    const state = buildInitialState({ template: makeTemplate(unitsPerItem), leaderId: 'leader1' });

    assert.strictEqual(state.slots.length, 3, 'debe haber 3 slots (uno por build)');
    assert.strictEqual(state.groups[0].maxPlayers, 3, 'max del grupo debe ser 3');
    assert.strictEqual(availableSlots(state).length, 3, 'las 3 opciones deben estar disponibles al inicio');

    let r = joinSlot(state, 'group_1~0', u('1'));
    assert.strictEqual(r.ok, true);
    r = joinSlot(state, 'group_1~1', u('2'));
    assert.strictEqual(r.ok, true);
    r = joinSlot(state, 'group_1~2', u('3'));
    assert.strictEqual(r.ok, true);

    assert.deepStrictEqual(groupOccupancy(state, 'group_1'), { current: 3, max: 3 });
    assert.strictEqual(availableSlots(state).length, 0, 'el GRUPO lleno debe ocultar las 3 opciones aunque las armas individuales no estén en su tope');
    assert.strictEqual(isRaidFull(state), true);
    assert.strictEqual(countActiveParticipants(state), 3);

    r = joinSlot(state, 'group_1~0', u('4'));
    assert.strictEqual(r.ok, false);
    assert.ok(['group_full', 'slot_full'].includes(r.reason), `reason inesperado: ${r.reason}`);

    addToWaitlist(state, u('4'), ['group_1~1']);

    const cannotGoResult = setCannotGo(state, u('2'));
    assert.strictEqual(cannotGoResult.ok, true);
    assert.deepStrictEqual(cannotGoResult.freedSlotIds, ['group_1~1']);
    state.cannotGo[0].at = new Date(0);
    const repeatedCannotGo = toggleCannotGo(state, u('2'));
    assert.strictEqual(repeatedCannotGo.toggled, 'updated', 'un segundo clic debe renovar la hora de la baja');
    assert.strictEqual(state.cannotGo.length, 1, 'la baja debe permanecer en la lista');
    assert.ok(state.cannotGo[0].at > new Date(0), 'debe actualizarse la hora de la baja');

    const rejoinState = buildInitialState({ template: makeTemplate(1), leaderId: '1' });
    setCannotGo(rejoinState, u('rejoin'));
    assert.strictEqual(joinSlot(rejoinState, 'group_1~0', u('rejoin')).ok, true, 'puede reinscribirse después de avisar');
    assert.deepStrictEqual(rejoinState.cannotGo, [], 'al reinscribirse deja la lista de bajas');
    assert.strictEqual(toggleCannotGo(rejoinState, u('rejoin')).toggled, 'added', 'un nuevo aviso registra una hora nueva');
    const expectedAvailable = unitsPerItem === 1 ? 1 : 3;
    assert.strictEqual(availableSlots(state).length, expectedAvailable, 'reaparecen las opciones correctas');

    const promoted = promoteFromWaitlist(state, cannotGoResult.freedSlotIds);
    assert.strictEqual(promoted.length, 1);
    assert.strictEqual(promoted[0].userId, '4');
    assert.strictEqual(promoted[0].slotId, 'group_1~1');
    assert.strictEqual(availableSlots(state).length, 0, 'vuelve a estar lleno tras la promoción');
    assert.strictEqual(countActiveParticipants(state), 3);
  }

  function runLooterExclusivity() {

    const fullRaid = () => {
      const state = buildInitialState({
        template: makeTemplate(1),
        leaderId: 'leader1',
        lootersMax: 2,
      });
      joinSlot(state, 'group_1~0', u('1'));
      joinSlot(state, 'group_1~1', u('2'));
      joinSlot(state, 'group_1~2', u('3'));
      assert.strictEqual(isRaidFull(state), true, 'el raid debe estar lleno para poder ser looter');
      return state;
    };
    const looterIds = (state) => state.looters.users.map((l) => l.userId);

    let state = fullRaid();
    assert.strictEqual(joinLooter(state, u('9')).ok, true);
    assert.deepStrictEqual(looterIds(state), ['9']);
    toggleCannotGo(state, u('9'));
    assert.deepStrictEqual(looterIds(state), [], 'el looter debe salir de looters al marcar "no puedo ir"');
    assert.deepStrictEqual(state.cannotGo.map((c) => c.userId), ['9']);

    state = fullRaid();
    joinLooter(state, u('9'));
    addToWaitlist(state, u('9'), ['group_1~0']);
    assert.deepStrictEqual(looterIds(state), [], 'el looter debe salir de looters al pasar a lista de espera');
    assert.deepStrictEqual(state.waitlist.map((w) => w.userId), ['9']);

    state = fullRaid();
    joinLooter(state, u('9'));
    toggleCannotGo(state, u('2'));
    assert.strictEqual(joinSlot(state, 'group_1~1', u('9')).ok, true);
    assert.deepStrictEqual(looterIds(state), [], 'el looter debe salir de looters al ocupar plaza');

    state = fullRaid();
    addToWaitlist(state, u('4'), ['group_1~0']);
    const result = joinLooter(state, u('1'));
    assert.strictEqual(result.ok, true);
    assert.deepStrictEqual(result.freedSlotIds, ['group_1~0'], 'pasar a looter libera la plaza');
    assert.strictEqual(countActiveParticipants(state), 2, 'el nuevo looter ya no ocupa plaza');
    const promoted = promoteFromWaitlist(state, result.freedSlotIds);
    assert.deepStrictEqual(promoted.map((p) => p.userId), ['4'], 'el hueco liberado se promueve');
    assert.strictEqual(isRaidFull(state), true, 'el raid vuelve a estar lleno tras la promoción');
    assert.deepStrictEqual(looterIds(state), ['1']);

    state = fullRaid();
    joinLooter(state, u('9'));
    assert.deepStrictEqual(kickUser(state, '9'), { wasInSlot: false, freedSlotIds: [], wasLooter: true });
    assert.deepStrictEqual(looterIds(state), []);

    const sinLooters = buildInitialState({ template: makeTemplate(1), leaderId: 'leader1' });
    delete sinLooters.looters;
    assert.strictEqual(leaveLooter(sinLooters, '1').ok, false);
    assert.strictEqual(joinSlot(sinLooters, 'group_1~0', u('1')).ok, true);
  }

  run(3);
  run(1);
  runLooterExclusivity();
});
