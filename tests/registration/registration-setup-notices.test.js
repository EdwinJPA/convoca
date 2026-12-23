const assert = require('node:assert/strict');
const { mock, test } = require('node:test');
const registration = require('../../src/features/registration/application/registration-service');
const { handleInteraction } = require('../../src/features/registration/presentation/registration-setup-controller');

const GUILD_ID = '222222222222222222';
const USER_ID = '111111111111111111';
const MEMBER_ID = '333333333333333333';
const rule = {
  entityType: 'guild', entityId: 'guild-1', entityName: 'Gremio Norte', entityTag: 'NORT', primaryRoleId: '444444444444444444',
};

const submit = async (action, properties = {}) => {
  let payload;
  const reply = async (next) => { payload = next; };
  await handleInteraction({
    customId: `regcfg:${action}`,
    guildId: GUILD_ID,
    guild: { id: GUILD_ID, members: { me: { permissions: { has: () => true } } }, roles: { cache: new Map() } },
    member: { permissions: { has: () => true } },
    user: { id: USER_ID },
    message: { id: 'panel' },
    isButton: () => false,
    isModalSubmit: () => false,
    deferUpdate: async () => {},
    editReply: reply,
    followUp: reply,
    ...properties,
  });
  return payload.content;
};

test('el panel confirma al desvincular a un usuario y al eliminar un gremio', async (context) => {
  context.after(() => mock.restoreAll());
  mock.method(registration, 'getConfig', async () => ({ region: 'americas', enabled: true }));
  mock.method(registration, 'getRules', async () => [rule]);
  mock.method(registration, 'removeRegistration', async () => true);
  const removed = mock.method(registration, 'removeGuildRule', async () => {});

  const unlinked = await submit(`unlink-submit:${USER_ID}:${GUILD_ID}`, {
    isModalSubmit: () => true,
    fields: { getTextInputValue: () => MEMBER_ID },
  });
  assert.equal(unlinked, `✅ Se desvinculó el personaje de <@${MEMBER_ID}>.`);

  const deleted = await submit(`remove-confirm:${USER_ID}:${GUILD_ID}:${rule.entityId}`, { isButton: () => true });
  assert.equal(deleted, '✅ Gremio **Gremio Norte** eliminado.');
  assert.deepEqual(removed.mock.calls[0].arguments, [{ guildId: GUILD_ID, entityId: rule.entityId }]);
});
