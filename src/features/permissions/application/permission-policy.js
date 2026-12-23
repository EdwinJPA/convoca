const { PermissionFlagsBits } = require('discord.js');
const { hasConfiguredEconomyRole } = require('../../economy/application/economy-role-service');
const { checkAuthorizedRole } = require('./role-check');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('permissions');

const RULES = {
  admin: {
    label: 'Administradores del servidor',
    check: ({ guild, member }) => Boolean(guild && member?.permissions?.has(PermissionFlagsBits.Administrator)),
  },
  authorizedRole: {
    label: 'Rol gestor configurado en /setup',
    check: checkAuthorizedRole,
  },
  balanceRole: {
    label: 'Rol de balance configurado en /setup',
    check: ({ guildId, member }) => hasConfiguredEconomyRole(member, guildId),
  },
  everyone: {
    label: 'Todos los miembros',
    check: () => true,
  },
};

const passesRule = async (interaction, rule) => {
  try {
    return Boolean(await RULES[rule].check(interaction));
  } catch (error) {
    logger.error(`No se pudo comprobar la regla "${rule}":`, error);
    return false;
  }
};

const evaluatePolicy = async (interaction, allowedRules) => {
  for (const rule of allowedRules) {
    if (await passesRule(interaction, rule)) return true;
  }
  return false;
};

const formatPolicyRequirement = (allowedRules) => allowedRules.map((rule) => RULES[rule].label).join(' o ');

module.exports = { evaluatePolicy, formatPolicyRequirement };
