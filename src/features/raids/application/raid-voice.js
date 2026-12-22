const { ChannelType, OverwriteType, PermissionFlagsBits } = require('discord.js');
const TemporaryVoiceChannel = require('../../temporary-voice/infrastructure/temporary-voice-channel.model');
const {
  deleteTemporaryChannelIfEmpty,
} = require('../../temporary-voice/application/temporary-voice-service');
const { collectAllowedMemberIds } = require('./raid-thread');
const { clearRaidVoiceReference } = require('./raid-voice-reference');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('raids');

const syncQueues = new Map();

const memberPermissions = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.Connect,
  PermissionFlagsBits.Speak,
  PermissionFlagsBits.Stream,
  PermissionFlagsBits.UseVAD,
];

const botPermissions = [
  ...memberPermissions,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.MoveMembers,
];

const buildRaidVoiceName = (raid) => {
  const suffix = raid?.eventId ? ` · #${raid.eventId}` : '';
  const title = String(raid?.title || '').trim() || 'Raid';
  return `🔊 ${title.slice(0, Math.max(1, 97 - suffix.length))}${suffix}`.slice(0, 100);
};

const resolveLiveAllowedIds = async (guild, raid) => {
  const requested = [...collectAllowedMemberIds(raid)];
  const missing = requested.filter((id) => !guild.members.cache.has(id));
  if (missing.length > 0) {
    await guild.members.fetch({ user: missing, time: 15_000 }).catch(() => null);
  }
  return requested.filter((id) => guild.members.cache.has(id));
};

const buildPermissionOverwrites = (guild, allowedIds, visibilityRoleId = null) => {
  const overwrites = [{
    id: guild.id,
    type: OverwriteType.Role,
    deny: [
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.Connect,
    ],
  }];

  if (guild.members.me?.id) {
    overwrites.push({
      id: guild.members.me.id,
      type: OverwriteType.Member,
      allow: botPermissions,
    });
  }

  if (visibilityRoleId && visibilityRoleId !== guild.id && guild.roles?.cache?.has(visibilityRoleId)) {
    overwrites.push({
      id: visibilityRoleId,
      type: OverwriteType.Role,
      allow: [PermissionFlagsBits.ViewChannel],
    });
  }

  for (const userId of allowedIds) {
    if (userId === guild.members.me?.id) continue;
    overwrites.push({
      id: userId,
      type: OverwriteType.Member,
      allow: memberPermissions,
    });
  }
  return overwrites;
};

const fetchRaidVoiceChannel = async (guild, channelId) => {
  if (!guild || !channelId) return null;
  return guild.channels.cache.get(channelId)
    || await guild.channels.fetch(channelId).catch(() => null);
};

const resolveRaidVoiceLocation = async (guild, raid) => {
  if (raid.voiceCategoryId) {
    const category = await fetchRaidVoiceChannel(guild, raid.voiceCategoryId);
    if (category?.type !== ChannelType.GuildCategory) {
      return { error: 'voice_category_gone' };
    }
    return {
      parentId: category.id,
      permissionTarget: category,
    };
  }

  const sourceChannel = await fetchRaidVoiceChannel(guild, raid.channelId);
  if (!sourceChannel) return null;

  const parent = sourceChannel.parent
    || (sourceChannel.parentId
      ? await fetchRaidVoiceChannel(guild, sourceChannel.parentId)
      : null);
  const category = parent?.type === ChannelType.GuildCategory
    ? parent
    : parent?.parent
      || (parent?.parentId ? await fetchRaidVoiceChannel(guild, parent.parentId) : null);
  return {
    parentId: category?.type === ChannelType.GuildCategory ? category.id : null,
    permissionTarget: category?.type === ChannelType.GuildCategory ? category : sourceChannel,
  };
};

const createRaidVoiceChannel = async ({ guild, raid, actorId }) => {
  if (raid.voiceChannelId) {
    const existing = await fetchRaidVoiceChannel(guild, raid.voiceChannelId);
    if (existing?.type === ChannelType.GuildVoice) {
      return { ok: true, reason: 'already_exists', channel: existing, allowedCount: collectAllowedMemberIds(raid).size };
    }
    raid.voiceChannelId = null;
  }

  const location = await resolveRaidVoiceLocation(guild, raid);
  if (!location) return { ok: false, reason: 'source_channel_gone' };
  if (location.error) return { ok: false, reason: location.error };

  const permissions = location.permissionTarget?.permissionsFor?.(guild.members.me);
  if (!permissions?.has([
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.Connect,
    PermissionFlagsBits.ManageChannels,
    PermissionFlagsBits.MoveMembers,
  ])) {
    return { ok: false, reason: 'missing_permissions' };
  }

  const allowedIds = await resolveLiveAllowedIds(guild, raid);
  if (allowedIds.length === 0) return { ok: false, reason: 'no_participants' };

  let channel;
  try {
    channel = await guild.channels.create({
      name: buildRaidVoiceName(raid),
      type: ChannelType.GuildVoice,
      ...(location.parentId ? { parent: location.parentId } : {}),
      permissionOverwrites: buildPermissionOverwrites(guild, allowedIds, raid.voiceVisibilityRoleId),
      reason: `Canal privado para el raid #${raid.eventId}`,
    });
    await TemporaryVoiceChannel.findOneAndUpdate(
      { channelId: channel.id },
      {
        guildId: guild.id,
        channelId: channel.id,
        generatorChannelId: null,
        ownerId: actorId || raid.leaderId,
        raidId: raid.eventId,
        createdAt: new Date(),
      },
      { upsert: true, returnDocument: 'after', runValidators: true },
    );
    return { ok: true, reason: 'created', channel, allowedCount: allowedIds.length, allowedIds };
  } catch (error) {
    if (channel?.members?.size === 0) {
      await channel.delete('Creación del canal privado del raid incompleta').catch(() => {});
    }
    await TemporaryVoiceChannel.deleteOne({ channelId: channel?.id }).catch(() => {});
    throw error;
  }
};

const syncRaidVoiceChannel = (guild, raid) => {
  const key = `${guild?.id}:${raid?.eventId}`;
  const tail = syncQueues.get(key) || Promise.resolve();
  const run = tail.then(() => syncRaidVoiceChannelNow(guild, raid));
  const guarded = run.catch(() => {});
  syncQueues.set(key, guarded);
  guarded.then(() => {
    if (syncQueues.get(key) === guarded) syncQueues.delete(key);
  });
  return run;
};

const syncRaidVoiceChannelNow = async (guild, raid) => {
  if (!raid?.voiceChannelId) return { ok: false, reason: 'no_channel' };
  const channel = await fetchRaidVoiceChannel(guild, raid.voiceChannelId);
  if (!channel || channel.type !== ChannelType.GuildVoice) return { ok: false, reason: 'gone' };

  if (raid.status !== 'active') {
    return { ok: true, reason: 'frozen', channel };
  }

  const allowedIds = await resolveLiveAllowedIds(guild, raid);
  await channel.permissionOverwrites.set(
    buildPermissionOverwrites(guild, allowedIds, raid.voiceVisibilityRoleId),
    `Sincronización de participantes del raid #${raid.eventId}`,
  );
  const allowed = new Set(allowedIds);
  const unauthorized = [...(channel.members?.values() || [])]
    .filter((member) => member.id !== guild.members.me?.id && !allowed.has(member.id));
  const disconnected = await Promise.allSettled(unauthorized.map((member) =>
    member.voice.disconnect(`Salió del raid #${raid.eventId}`)));
  for (const failure of disconnected) {
    if (failure.status === 'rejected') {
      logger.warn(`No se pudo sacar a un usuario del canal del raid #${raid.eventId}:`, failure.reason?.message);
    }
  }
  return { ok: true, channel, allowedCount: allowedIds.length };
};

const discardRaidVoiceChannel = async (channel) => {
  if (!channel) return;
  await channel.delete('Se revirtió la creación del canal del raid').catch(() => {});
  await TemporaryVoiceChannel.deleteOne({ channelId: channel.id }).catch(() => {});
};

const deleteRaidVoiceChannelIfEmpty = async (guild, raid) => {
  if (!raid?.voiceChannelId) return false;
  const channel = await fetchRaidVoiceChannel(guild, raid.voiceChannelId);
  if (!channel) {
    await clearRaidVoiceReference({
      guildId: guild.id,
      raidId: raid.eventId,
      channelId: raid.voiceChannelId,
    });
    return false;
  }
  return deleteTemporaryChannelIfEmpty(channel, `Raid #${raid.eventId} finalizado`);
};

module.exports = {
  buildPermissionOverwrites,
  createRaidVoiceChannel,
  deleteRaidVoiceChannelIfEmpty,
  discardRaidVoiceChannel,
  syncRaidVoiceChannel,
};
