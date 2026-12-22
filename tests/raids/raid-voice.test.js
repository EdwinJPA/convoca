const assert = require('node:assert/strict');
const {
  ChannelType,
  OverwriteType,
  PermissionFlagsBits,
} = require('discord.js');
const TemporaryVoiceChannel = require('../../src/features/temporary-voice/infrastructure/temporary-voice-channel.model');
const raidVoice = require('../../src/features/raids/application/raid-voice');
const raidRegistry = require('../../src/features/raids/application/raid-registry');
const {
  handleStartEvent,
} = require('../../src/features/raids/presentation/raid-lifecycle-handlers');
const { routeRaidInteraction } = require('../../src/features/raids/presentation/raid-interactions');
const { sendRaidStartNotice } = require('../../src/features/raids/application/raid-start-notice');
const { renderRaidEmbed } = require('../../src/features/raids/rendering/raid-embed-renderer');
const {
  renderRaidComponents,
} = require('../../src/features/raids/rendering/raid-component-renderer');

const saved = {
  trackedUpdate: TemporaryVoiceChannel.findOneAndUpdate,
  trackedDelete: TemporaryVoiceChannel.deleteOne,
};

const raid = {
  eventId: 'VOICE1',
  guildId: 'guild-1',
  channelId: 'raid-text-1',
  title: 'Avaloniana 8.3',
  status: 'active',
  leaderId: 'leader',
  voiceChannelId: null,
  voiceVisibilityRoleId: 'viewer-role',
  groups: [{ groupKey: 'dps', displayName: 'DPS', emoji: '⚔️', maxPlayers: 3, order: 0 }],
  slots: [{
    slotId: 'dps~0', groupKey: 'dps', itemIndex: 0, label: 'DPS', emoji: '⚔️', units: 3,
    users: [{ userId: 'user-1', username: 'Uno' }, { userId: 'user-2', username: 'Dos' }],
  }],
  looters: { max: 2, users: [{ userId: 'looter-1', username: 'Looter' }] },
  waitlist: [{ userId: 'waiting-1' }],
  cannotGo: [{ userId: 'absent-1' }],
};

(async () => {
  const granted = [
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.Connect,
    PermissionFlagsBits.ManageChannels,
    PermissionFlagsBits.MoveMembers,
  ];
  const category = {
    id: 'category-1',
    type: ChannelType.GuildCategory,
    permissionsFor: () => ({ has: (values) => values.every((value) => granted.includes(value)) }),
  };
  const sourceChannel = {
    id: raid.channelId,
    type: ChannelType.GuildText,
    parentId: category.id,
    parent: category,
    permissionsFor: () => ({ has: (values) => values.every((value) => granted.includes(value)) }),
  };
  const memberIds = ['bot-1', 'leader', 'user-1', 'user-2', 'looter-1', 'waiting-1', 'absent-1'];
  const memberCache = new Map(memberIds.map((id) => [id, { id }]));
  const channelCache = new Map([[sourceChannel.id, sourceChannel], [category.id, category]]);
  let createdOptions;
  let syncedOverwrites;
  const createdChannel = {
    id: 'raid-voice-1',
    type: ChannelType.GuildVoice,
    members: new Map(),
    toString: () => '<#raid-voice-1>',
    permissionOverwrites: {
      set: async (overwrites) => { syncedOverwrites = overwrites; },
    },
    delete: async () => { createdChannel.deleted = true; channelCache.delete(createdChannel.id); },
  };
  const guild = {
    id: 'guild-1',
    roles: { cache: new Map([
      ['guild-1', { id: 'guild-1', name: '@everyone' }],
      ['viewer-role', { id: 'viewer-role', name: 'Espectadores' }],
    ]) },
    members: {
      me: { id: 'bot-1' },
      cache: memberCache,
      fetch: async () => memberCache,
    },
    channels: {
      cache: channelCache,
      fetch: async (id) => channelCache.get(id) || null,
      create: async (options) => {
        createdOptions = options;
        createdChannel.guild = guild;
        channelCache.set(createdChannel.id, createdChannel);
        return createdChannel;
      },
    },
  };

  let tracked;
  TemporaryVoiceChannel.findOneAndUpdate = async (_filter, update) => { tracked = update; return update; };
  TemporaryVoiceChannel.deleteOne = async () => ({ deletedCount: 1 });

  const result = await raidVoice.createRaidVoiceChannel({ guild, raid, actorId: 'leader' });
  assert.equal(result.ok, true);
  assert.equal(result.reason, 'created');
  assert.equal(result.allowedCount, 4);
  assert.equal(createdOptions.parent, category.id);
  assert.equal(createdOptions.type, ChannelType.GuildVoice);
  assert.match(createdOptions.name, /Avaloniana 8\.3/);
  assert.equal(tracked.raidId, raid.eventId);

  const configuredCategory = {
    id: 'voice-category-2',
    type: ChannelType.GuildCategory,
    permissionsFor: () => ({ has: (values) => values.every((value) => granted.includes(value)) }),
  };
  channelCache.set(configuredCategory.id, configuredCategory);
  const separateVoiceRaid = {
    ...raid,
    eventId: 'VOICE-CATEGORY',
    voiceChannelId: null,
    voiceCategoryId: configuredCategory.id,
  };
  const separateVoiceResult = await raidVoice.createRaidVoiceChannel({ guild, raid: separateVoiceRaid, actorId: 'leader' });
  assert.equal(separateVoiceResult.ok, true, 'la sala debe crearse en la categoría configurada');
  assert.equal(createdOptions.parent, configuredCategory.id, 'la categoría de voz debe prevalecer sobre la del canal de menciones');

  const rootTextChannel = {
    id: 'root-text-1',
    type: ChannelType.GuildText,
    parentId: null,
    permissionsFor: () => ({ has: (values) => values.every((value) => granted.includes(value)) }),
  };
  channelCache.set(rootTextChannel.id, rootTextChannel);
  const rootRaid = { ...raid, eventId: 'VOICE2', channelId: rootTextChannel.id, voiceChannelId: null };
  const rootResult = await raidVoice.createRaidVoiceChannel({ guild, raid: rootRaid, actorId: 'leader' });
  assert.equal(rootResult.ok, true, 'la sala del raid debe funcionar sin una categoría configurada');
  assert.equal(createdOptions.parent, undefined, 'un raid publicado fuera de una categoría crea su sala en la raíz');
  assert.equal(tracked.generatorChannelId, null);

  const missingSourceResult = await raidVoice.createRaidVoiceChannel({
    guild,
    raid: { ...raid, eventId: 'VOICE3', channelId: 'missing-channel', voiceChannelId: null },
    actorId: 'leader',
  });
  assert.equal(missingSourceResult.reason, 'source_channel_gone');

  const missingCategoryResult = await raidVoice.createRaidVoiceChannel({
    guild,
    raid: { ...raid, eventId: 'VOICE4', voiceChannelId: null, voiceCategoryId: 'missing-category' },
    actorId: 'leader',
  });
  assert.equal(missingCategoryResult.reason, 'voice_category_gone');

  const overwriteById = new Map(createdOptions.permissionOverwrites.map((overwrite) => [overwrite.id, overwrite]));
  assert.equal(overwriteById.get(guild.id).type, OverwriteType.Role);
  assert(overwriteById.get(guild.id).deny.includes(PermissionFlagsBits.ViewChannel));
  assert(overwriteById.get(guild.id).deny.includes(PermissionFlagsBits.Connect));
  for (const id of ['leader', 'user-1', 'user-2', 'looter-1']) {
    assert(overwriteById.get(id).allow.includes(PermissionFlagsBits.Connect), `${id} debe poder entrar`);
  }
  assert(overwriteById.get('viewer-role').allow.includes(PermissionFlagsBits.ViewChannel));
  assert.equal(overwriteById.get('viewer-role').allow.includes(PermissionFlagsBits.Connect), false);
  assert.equal(overwriteById.has('waiting-1'), false);
  assert.equal(overwriteById.has('absent-1'), false);

  const visibilityOverwrites = raidVoice.buildPermissionOverwrites(guild, ['leader'], 'viewer-role');
  const visibilityRole = visibilityOverwrites.find((overwrite) => overwrite.id === 'viewer-role');
  assert(visibilityRole.allow.includes(PermissionFlagsBits.ViewChannel));
  assert.equal(visibilityRole.allow.includes(PermissionFlagsBits.Connect), false, 'el rol de visibilidad no puede entrar');

  raid.voiceChannelId = createdChannel.id;
  let disconnected = false;
  createdChannel.members.set('user-2', {
    id: 'user-2',
    voice: { disconnect: async () => { disconnected = true; } },
  });
  raid.slots[0].users = [{ userId: 'user-1', username: 'Uno' }];
  raid.looters.users.push({ userId: 'user-3', username: 'Tres' });
  memberCache.set('user-3', { id: 'user-3' });
  const syncResult = await raidVoice.syncRaidVoiceChannel(guild, raid);
  assert.equal(syncResult.ok, true);
  const syncedIds = new Set(syncedOverwrites.map((overwrite) => overwrite.id));
  assert(syncedIds.has('user-1'));
  assert(syncedIds.has('user-3'));
  assert(!syncedIds.has('user-2'));
  assert(!syncedIds.has('waiting-1'));
  assert.equal(disconnected, true, 'quien sale del raid debe abandonar la sala');

  let releaseFirstSync;
  const firstSyncGate = new Promise((resolve) => { releaseFirstSync = resolve; });
  let syncCalls = 0;
  createdChannel.permissionOverwrites.set = async (overwrites) => {
    syncCalls += 1;
    if (syncCalls === 1) await firstSyncGate;
    syncedOverwrites = overwrites;
  };
  const firstSync = raidVoice.syncRaidVoiceChannel(guild, raid);
  await new Promise((resolve) => setImmediate(resolve));
  raid.slots[0].users.push({ userId: 'user-2', username: 'Dos' });
  const secondSync = raidVoice.syncRaidVoiceChannel(guild, raid);
  assert.equal(syncCalls, 1, 'dos sincronizaciones no deben modificar permisos en paralelo');
  releaseFirstSync();
  await Promise.all([firstSync, secondSync]);
  assert.equal(syncCalls, 2);
  assert(syncedOverwrites.some((overwrite) => overwrite.id === 'user-2'));

  raid.status = 'started';
  disconnected = false;
  raid.slots[0].users = [{ userId: 'user-1', username: 'Uno' }];
  const frozenSync = await raidVoice.syncRaidVoiceChannel(guild, raid);
  assert.equal(frozenSync.reason, 'frozen');
  assert.equal(syncCalls, 2, 'un evento iniciado no debe reescribir permisos');
  assert.equal(disconnected, false, 'un evento iniciado no debe desconectar usuarios');
  raid.status = 'active';

  let startReply;
  let renderedStart;
  const flowRaid = {
    ...raid,
    eventId: 'VOICEFLOW',
    voiceChannelId: null,
    status: 'active',
    startedBy: null,
    startedAt: null,
    save: async () => {},
  };
  const flowMessage = {
    id: 'message-flow',
    edit: async (payload) => {
      renderedStart = payload;
      return flowMessage;
    },
  };
  raidRegistry.register({ raidId: flowRaid.eventId, raid: flowRaid, message: flowMessage, templateName: 'T' });
  await handleStartEvent({
    guild,
    channel: { send: async () => {} },
    message: flowMessage,
    member: { id: 'leader' },
    user: { id: 'leader' },
    deferReply: async () => {},
    editReply: async (payload) => { startReply = payload; },
  }, flowRaid.eventId);
  assert.equal(flowRaid.status, 'closed', 'iniciar debe finalizar el raid');
  assert.equal(flowRaid.startedBy, 'leader');
  assert.equal(flowRaid.closedBy, 'leader');
  assert(flowRaid.startedAt instanceof Date);
  assert.match(startReply.content, /raid quedó finalizado/);
  assert(startReply.components.some((row) => row.components.some(
    (component) => component.data.custom_id?.startsWith('raid:attpick:')
  )), 'iniciar debe abrir el panel de asistencia');
  assert(renderedStart.components.flatMap((row) => row.components)
    .every((component) => !component.data.custom_id?.startsWith('raid:join')),
  'el mensaje iniciado no debe conservar controles de inscripción');
  assert(renderedStart.components.flatMap((row) => row.components)
    .every((component) => component.data.custom_id !== `raid:finish:${flowRaid.eventId}`),
  'el mensaje iniciado no debe mostrar Finalizar evento');
  raidRegistry.unregister(flowRaid.eventId);

  const raceRaid = {
    ...raid,
    eventId: 'VOICERACE',
    voiceChannelId: null,
    status: 'active',
    startedBy: null,
    startedAt: null,
    slots: [{
      slotId: 'dps~0', groupKey: 'dps', itemIndex: 0, label: 'DPS', emoji: '⚔️', units: 3,
      users: [{ userId: 'user-1', username: 'Uno' }],
    }],
    save: async () => {},
  };
  const raceMessage = { id: 'message-race', edit: async () => raceMessage };
  raidRegistry.register({ raidId: raceRaid.eventId, raid: raceRaid, message: raceMessage, templateName: 'T' });
  let releaseRaceLock;
  const raceGate = new Promise((resolve) => { releaseRaceLock = resolve; });
  const heldLock = raidRegistry.withRaidLock(raceRaid.eventId, () => raceGate);
  const startDuringRace = handleStartEvent({
    guild,
    channel: { send: async () => {} },
    message: raceMessage,
    member: { id: 'leader' },
    user: { id: 'leader' },
    deferReply: async () => {},
    editReply: async () => {},
  }, raceRaid.eventId);
  await new Promise((resolve) => setImmediate(resolve));
  let raceJoinReply;
  const joinDuringRace = routeRaidInteraction({
    customId: `raid:joinpick:${raceRaid.eventId}`,
    guild,
    user: { id: 'late-user', username: 'Tarde' },
    values: ['dps~0'],
    update: async (payload) => { raceJoinReply = payload; },
  });
  releaseRaceLock();
  await Promise.all([heldLock, startDuringRace, joinDuringRace]);
  assert.equal(raceRaid.status, 'closed');
  assert.equal(raceRaid.slots[0].users.some((user) => user.userId === 'late-user'), false);
  assert.match(raceJoinReply.content, /inscripciones.*cerradas/i);
  raidRegistry.unregister(raceRaid.eventId);

  const beforeStart = { ...raid, voiceChannelId: null };
  const startButton = renderRaidComponents(beforeStart, beforeStart)
    .flatMap((row) => row.components)
    .find((component) => component.data.custom_id === `raid:start:${raid.eventId}`);
  assert.equal(startButton.data.label, 'Iniciar evento');
  assert.equal(Boolean(startButton.data.disabled), false);
  const finishButton = renderRaidComponents(beforeStart, beforeStart)
    .flatMap((row) => row.components)
    .find((component) => component.data.custom_id === `raid:finish:${raid.eventId}`);
  assert.equal(finishButton, undefined, 'Finalizar evento ya no debe aparecer');

  const finalizedVoiceRaid = { ...raid, status: 'closed' };
  const startedButton = renderRaidComponents(finalizedVoiceRaid, finalizedVoiceRaid)
    .flatMap((row) => row.components)
    .find((component) => component.data.label === 'Ir al evento');
  assert.equal(startedButton.data.style, 5);
  assert.equal(startedButton.data.url, `https://discord.com/channels/${raid.guildId}/${raid.voiceChannelId}`);
  const voiceField = renderRaidEmbed(finalizedVoiceRaid, finalizedVoiceRaid).data.fields.find((field) => field.name.includes('Ir al evento'));
  assert.match(voiceField.value, /raid-voice-1/);

  const notices = [];
  const noticeIds = Array.from({ length: 105 }, (_, index) => String(100000000000000000n + BigInt(index)));
  const mentioned = await sendRaidStartNotice(
    { send: async (payload) => { notices.push(payload); } },
    raid.eventId,
    createdChannel.id,
    [...noticeIds, noticeIds[0]],
  );
  assert.equal(mentioned, 105);
  assert(notices.length > 1, 'las menciones deben dividirse para respetar los límites de Discord');
  assert(notices.every((notice) => notice.content.length <= 2000 && notice.allowedMentions.users.length <= 100));
  assert.deepEqual(notices.flatMap((notice) => notice.allowedMentions.users), noticeIds);
  assert(notices.every((notice) => notice.allowedMentions.parse.length === 0));

  console.log('✅ Inicio privado de raids por voz verificado');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => {
  TemporaryVoiceChannel.findOneAndUpdate = saved.trackedUpdate;
  TemporaryVoiceChannel.deleteOne = saved.trackedDelete;
});
