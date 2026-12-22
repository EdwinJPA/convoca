const { Events } = require('discord.js');
const memberLogs = require('../features/member-logs/application/member-log-service');
const registrations = require('../features/registration/application/registration-service');
const { getOrCreateServer } = require('../features/servers/application/server-service');
const temporaryVoice = require('../features/temporary-voice/application/temporary-voice-service');
const { clearUtcClockConfigByChannel } = require('../features/utc-clock/application/utc-clock-service');
const { handleInteraction } = require('./interaction-router');
const { runStartupTasks } = require('./startup-tasks');
const { createLogger } = require('../shared/logger');

const logger = createLogger('app');

const runIsolated = async (context, action) => {
  try {
    await action();
  } catch (error) {
    logger.error(`${context}:`, error);
  }
};

const onReady = async (client) => {
  logger.info(`${client.user.tag} está listo.`);
  await runStartupTasks(client);
};

const onGuildCreate = (guild) => runIsolated(
  `No se pudo registrar el servidor ${guild.id}`,
  () => getOrCreateServer(guild.id, guild.name),
);

const onMemberAdd = async (member) => {
  await runIsolated(
    `No se pudo registrar la entrada de ${member.id}`,
    () => memberLogs.handleMemberJoin(member, member.client.user),
  );
  await runIsolated(
    `No se pudo validar el registro de ${member.id}`,
    () => registrations.handleDiscordMemberJoin(member),
  );
};

const onMemberUpdate = (_previous, member) => runIsolated(
  `No se pudo actualizar el nombre de ${member.id}`,
  () => memberLogs.handleMemberUpdate(member),
);

const onMemberRemove = async (member) => {
  await runIsolated(
    `No se pudo registrar la salida de ${member.id}`,
    () => memberLogs.handleMemberLeave(member, member.client.user),
  );
  await runIsolated(
    `No se pudo actualizar el registro de ${member.id}`,
    () => registrations.handleDiscordMemberLeave(member),
  );
};

const onVoiceStateUpdate = (previous, current) => runIsolated(
  `No se pudo procesar el cambio de voz de ${current.id || previous.id}`,
  () => temporaryVoice.handleVoiceStateUpdate(previous, current),
);

const onChannelDelete = async (channel) => {
  await runIsolated(
    `No se pudo limpiar el canal ${channel.id}`,
    () => temporaryVoice.handleChannelDelete(channel),
  );
  await runIsolated(
    `No se pudo limpiar el reloj UTC del canal ${channel.id}`,
    () => clearUtcClockConfigByChannel(channel.id),
  );
};

const registerEvents = (client) => {
  client.once(Events.ClientReady, onReady);
  client.on(Events.GuildCreate, onGuildCreate);
  client.on(Events.GuildMemberAdd, onMemberAdd);
  client.on(Events.GuildMemberUpdate, onMemberUpdate);
  client.on(Events.GuildMemberRemove, onMemberRemove);
  client.on(Events.VoiceStateUpdate, onVoiceStateUpdate);
  client.on(Events.ChannelDelete, onChannelDelete);
  client.on(Events.InteractionCreate, handleInteraction);
};

module.exports = { registerEvents };
