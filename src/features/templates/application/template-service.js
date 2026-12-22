const Template = require('../infrastructure/template.model');
const Server = require('../../servers/infrastructure/server.model');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('templates');

const TEMPLATE_TITLE_COLLATION = { locale: 'es', strength: 2 };

const duplicateTitleError = (title) => {
  const error = new Error(`Ya existe una plantilla llamada "${String(title || '').trim()}" en este servidor.`);
  error.code = 'TEMPLATE_NAME_CONFLICT';
  return error;
};

const getTemplatesByServer = async (serverId) => {
  try {
    return await Template.find({ serverId });
  } catch (error) {
    logger.error('Error en getTemplatesByServer:', error);
    throw error;
  }
};

const getTemplateByName = async (templateName, serverId) => {
  try {
    return await Template.findOne({
      title: templateName,
      serverId
    }).collation(TEMPLATE_TITLE_COLLATION);
  } catch (error) {
    logger.error('Error en getTemplateByName:', error);
    throw error;
  }
};

const createTemplate = async (templateData, serverId) => {
  try {
    if (!templateData.title) {
      logger.error('createTemplate - Title es null o undefined:', templateData.title);
      throw new Error('Title es requerido y no puede ser null');
    }

    const template = new Template({
      ...templateData,
      notifyAll: Array.isArray(templateData.roles) && templateData.roles.length > 0,
      serverId
    });

    const savedTemplate = await template.save();

    await Server.findOneAndUpdate(
      { guildId: serverId },
      { $push: { templates: savedTemplate._id } }
    );

    return savedTemplate;
  } catch (error) {
    logger.error('Error en createTemplate:', error);
    if (error?.code === 11000) throw duplicateTitleError(templateData?.title);
    throw error;
  }
};

const withoutBuildFlag = (data) => {
  if (Array.isArray(data)) return data.map(withoutBuildFlag);
  if (!data || typeof data !== 'object') return data;
  return Object.fromEntries(Object.entries(data)
    .filter(([key]) => key !== 'sendBuildToPrivate')
    .map(([key, value]) => [key, withoutBuildFlag(value)]));
};

const buildVersionFilter = (expectedUpdatedAt) => {
  if (expectedUpdatedAt === null || expectedUpdatedAt === undefined) return {};
  return { updatedAt: expectedUpdatedAt.missing === true ? { $exists: false } : new Date(expectedUpdatedAt) };
};

const buildUpdate = (changes) => ({
  ...changes,
  updatedAt: new Date(),
  ...(changes.roles !== undefined && { notifyAll: Array.isArray(changes.roles) && changes.roles.length > 0 }),
  ...(changes.weapons !== undefined && { weapons: withoutBuildFlag(changes.weapons) }),
});

const updateTemplate = async (templateId, changes, serverId, expectedUpdatedAt = null) => {
  if (!templateId) throw new Error('Template ID es requerido');
  if (!serverId) throw new Error('serverId es requerido para actualizar un template');
  const versionFilter = buildVersionFilter(expectedUpdatedAt);
  try {
    const template = await Template.findOneAndUpdate(
      { _id: templateId, serverId, ...versionFilter },
      buildUpdate(changes),
      { returnDocument: 'after', runValidators: true },
    );
    if (template) return template;
  } catch (error) {
    logger.error('Error en updateTemplate:', error);
    throw error?.code === 11000 ? duplicateTitleError(changes?.title) : error;
  }
  throw new Error(versionFilter.updatedAt
    ? 'La plantilla cambió en otra sesión. Vuelve a abrir el editor para no sobrescribir esos cambios.'
    : `Template con ID ${templateId} no encontrado en este servidor`);
};

const deleteTemplate = async (templateId, serverId) => {
  try {
    if (!serverId) {
      throw new Error('serverId es requerido para eliminar un template');
    }

    const deletedTemplate = await Template.findOneAndDelete({ _id: templateId, serverId });
    if (!deletedTemplate) {
      return null;
    }

    await Server.findOneAndUpdate(
      { guildId: serverId },
      { $pull: { templates: templateId } }
    );

    return deletedTemplate;
  } catch (error) {
    logger.error('Error en deleteTemplate:', error);
    throw error;
  }
};

const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const getTemplateNames = async (serverId, query = '') => {
  try {
    const filter = { serverId };
    const text = String(query || '').trim();
    if (text) filter.title = { $regex: escapeRegex(text), $options: 'i' };

    const templates = await Template.find(filter, 'title')
      .sort({ title: 1 })
      .limit(25)
      .lean()
      .maxTimeMS(2000);

    return templates.map(template => ({
      name: template.title,
      value: template.title
    }));
  } catch (error) {
    logger.error('Error en getTemplateNames:', error);

    return [];
  }
};

module.exports = {
  getTemplatesByServer,
  getTemplateByName,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  getTemplateNames,
};
