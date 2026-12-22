const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const mongoose = require('mongoose');
const { ensureCollections } = require('../../src/database/bootstrap');
const { syncAuthorizedRoles } = require('../../src/features/permissions/application/authorized-role-service');
const registration = require('../../src/features/registration/application/registration-service');
const { getOrCreateServer } = require('../../src/features/servers/application/server-service');
const templates = require('../../src/features/templates/application/template-service');
const { seedWeaponsFromCatalog } = require('../../src/features/weapons/application/weapon-service');
const Weapon = require('../../src/features/weapons/infrastructure/weapon.model');
const { useDatabase } = require('./database');

const GUILD_ID = '100000000000000000';

useDatabase();
before(() => ensureCollections());

const createTemplate = (title, serverId = GUILD_ID) => templates.createTemplate({
  title,
  description: 'Prueba',
  weapons: { dps: { displayName: 'DPS', defaultEmoji: '⚔️', data: [{ name: 'Arco', emoji: '🏹', units: 2 }] } },
}, serverId);

test('el arranque se puede repetir sin errores ni duplicados', async () => {
  await ensureCollections();
  const collections = await mongoose.connection.db.listCollections().toArray();
  assert.ok(collections.length >= 19);
});

test('un servidor se registra una sola vez', async () => {
  const first = await getOrCreateServer(GUILD_ID, 'Servidor');
  const second = await getOrCreateServer(GUILD_ID, 'Servidor');
  assert.equal(String(first._id), String(second._id));
});

test('el catálogo de armas solo inserta lo que falta y desactiva lo obsoleto', async () => {
  const first = await seedWeaponsFromCatalog();
  assert.equal(first.inserted, first.total);
  await Weapon.create({
    emojiId: '999999999999999999', name: 'Retirada', category: 'x', categoryDisplayName: 'X', categoryDefaultEmoji: '1',
  });
  const second = await seedWeaponsFromCatalog();
  assert.equal(second.inserted, 0);
  assert.equal(second.deactivated, 1);
});

test('los títulos de plantilla son únicos por servidor sin distinguir mayúsculas', async () => {
  await createTemplate('Avalon');
  await assert.rejects(createTemplate('AVALON'), /Ya existe|nombre/i);
  await assert.doesNotReject(createTemplate('Avalon', '200000000000000000'));
});

test('editar una plantilla detecta cambios hechos en otra sesión', async () => {
  const template = await createTemplate('Concurrente');
  const openedAt = template.updatedAt;
  await new Promise((resolve) => setTimeout(resolve, 5));
  const updated = await templates.updateTemplate(template._id, { roles: ['1'] }, GUILD_ID, openedAt);
  assert.equal(updated.notifyAll, true);
  assert.ok(updated.updatedAt > openedAt);
  await assert.rejects(
    templates.updateTemplate(template._id, { title: 'Perdido' }, GUILD_ID, openedAt),
    /cambió en otra sesión/,
  );
  await assert.rejects(templates.updateTemplate(template._id, { title: 'Ajeno' }, 'otro'), /no encontrado/);
});

test('los roles gestores se sincronizan con la selección', async () => {
  const sync = (roles) => syncAuthorizedRoles({ serverId: GUILD_ID, roles, addedBy: 'admin' });
  assert.equal((await sync([{ id: '1', name: 'A' }, { id: '2', name: 'B' }])).length, 2);
  assert.deepEqual((await sync([{ id: '2', name: 'Nuevo' }])).map(({ roleId, roleName }) => [roleId, roleName]), [['2', 'Nuevo']]);
  assert.equal((await sync([])).length, 0);
});

test('la expulsión al salir del gremio está desactivada hasta que se activa', async () => {
  const change = (enabled) => registration.setKickOnDeparture({ guildId: GUILD_ID, enabled, updatedBy: 'admin' });
  await assert.rejects(change(true), /Selecciona primero/);
  await registration.configure({ guildId: GUILD_ID, region: 'americas', auditChannelId: null, updatedBy: 'admin' });
  assert.equal((await registration.getConfig(GUILD_ID)).kickOnDeparture, false);
  assert.equal((await change(true)).kickOnDeparture, true);
  await registration.configure({ guildId: GUILD_ID, region: 'americas', auditChannelId: '1', updatedBy: 'admin' });
  assert.equal((await registration.getConfig(GUILD_ID)).kickOnDeparture, true);
});
