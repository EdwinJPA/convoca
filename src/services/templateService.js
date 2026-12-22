const Template = require('../database/models/Template');
const Server = require('../database/models/Server');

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
    console.error('[ERROR] Error en getTemplatesByServer:', error);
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
    console.error('[ERROR] Error en getTemplateByName:', error);
    throw error;
  }
};

const getTemplateById = async (templateId, serverId) => {
  try {
    return await Template.findOne({ _id: templateId, serverId });
  } catch (error) {
    console.error('[ERROR] Error en getTemplateById:', error.message);
    return null;
  }
};

const createTemplate = async (templateData, serverId) => {
  try {
    if (!templateData.title) {
      console.log('[ERROR] createTemplate - Title es null o undefined:', templateData.title);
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
    console.error('[ERROR] Error en createTemplate:', error);
    if (error?.code === 11000) throw duplicateTitleError(templateData?.title);
    throw error;
  }
};

const updateTemplate = async (templateId, updateData, serverId, expectedUpdatedAt = null) => {
  try {
    console.log(`[DEBUG] updateTemplate - Actualizando template ${templateId}`);
    console.log(`[DEBUG] updateTemplate - Datos recibidos:`, JSON.stringify(updateData, null, 2));
    
    if (!templateId) {
      throw new Error('Template ID es requerido');
    }
    if (!serverId) {
      throw new Error('serverId es requerido para actualizar un template');
    }
    
    const safeUpdate = { ...updateData, updatedAt: new Date() };
    if (safeUpdate.roles !== undefined) {
      safeUpdate.notifyAll = Array.isArray(safeUpdate.roles) && safeUpdate.roles.length > 0;
    }

    if (safeUpdate.weapons !== undefined) {
      console.log(`[DEBUG] updateTemplate - Validando estructura de weapons`);
      console.log(`[DEBUG] updateTemplate - weapons type:`, typeof updateData.weapons);
      console.log(`[DEBUG] updateTemplate - weapons isArray:`, Array.isArray(updateData.weapons));

      const removeSendBuild = (data) => {
        if (Array.isArray(data)) {
          return data.map(item => removeSendBuild(item));
        } else if (data && typeof data === 'object') {
          const cleaned = {};
          for (const [k, v] of Object.entries(data)) {
            if (k === 'sendBuildToPrivate') continue;
            cleaned[k] = removeSendBuild(v);
          }
          return cleaned;
        }
        return data;
      };

      safeUpdate.weapons = removeSendBuild(safeUpdate.weapons);
    }

    const filter = { _id: templateId, serverId };
    const hasConcurrencyCheck = expectedUpdatedAt !== null && expectedUpdatedAt !== undefined;
    if (expectedUpdatedAt?.missing === true) {
      filter.updatedAt = { $exists: false };
    } else if (hasConcurrencyCheck) {
      filter.updatedAt = new Date(expectedUpdatedAt);
    }

    const result = await Template.findOneAndUpdate(
      filter,
      safeUpdate,
      { new: true, runValidators: true }
    );
    
    if (!result) {
      throw new Error(hasConcurrencyCheck
        ? 'La plantilla cambió en otra sesión. Vuelve a abrir el editor para no sobrescribir esos cambios.'
        : `Template con ID ${templateId} no encontrado en este servidor`);
    }
    
    console.log(`[DEBUG] updateTemplate - Template actualizado exitosamente`);
    console.log(`[DEBUG] updateTemplate - Resultado:`, {
      id: result._id,
      title: result.title,
      weaponsType: typeof result.weapons,
      weaponsLength: Array.isArray(result.weapons) ? result.weapons.length : 'N/A'
    });
    
    return result;
  } catch (error) {
    console.error('[ERROR] Error en updateTemplate:', error);
    console.error('[ERROR] Template ID:', templateId);
    console.error('[ERROR] Update data:', JSON.stringify(updateData, null, 2));
    if (error?.code === 11000) throw duplicateTitleError(updateData?.title);
    throw error;
  }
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
    console.error('[ERROR] Error en deleteTemplate:', error);
    throw error;
  }
};

const escapeRegex = (texto) => String(texto).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const getTemplateNames = async (serverId, query = '') => {
  try {
    const filtro = { serverId };
    const texto = String(query || '').trim();
    if (texto) filtro.title = { $regex: escapeRegex(texto), $options: 'i' };

    const templates = await Template.find(filtro, 'title')
      .sort({ title: 1 })
      .limit(25)
      .lean()
      .maxTimeMS(2000);

    return templates.map(template => ({
      name: template.title,
      value: template.title
    }));
  } catch (error) {
    console.error('[ERROR] Error en getTemplateNames:', error);

    return [];
  }
};

const migrateTemplatesFromFiles = async (serverId) => {
  try {
    const fs = require('fs');
    const path = require('path');

    const templatesPath = path.join(__dirname, '../templates');
    const templateFiles = fs.readdirSync(templatesPath).filter(file => file.endsWith('.json'));

    const migratedTemplates = [];

    for (const file of templateFiles) {
      const filePath = path.join(templatesPath, file);
      const templateData = JSON.parse(fs.readFileSync(filePath, 'utf8'));

      const existingTemplate = await getTemplateByName(templateData.title, serverId);

      if (!existingTemplate) {
        if (!templateData.url) {
          templateData.url = "";
        }

        if (templateData.weapons) {
          Object.keys(templateData.weapons).forEach(weaponKey => {
            if (templateData.weapons[weaponKey].data) {
              templateData.weapons[weaponKey].data.forEach(weapon => {
                if (!weapon.url) {
                  weapon.url = "";
                }
                if (weapon.sendBuildToPrivate === undefined) {
                  weapon.sendBuildToPrivate = true;
                }
              });
            }
          });
        }

        const template = await createTemplate(templateData, serverId);
        migratedTemplates.push(template);
      }
    }

    return migratedTemplates;
  } catch (error) {
    console.error('[ERROR] Error en migrateTemplatesFromFiles:', error);
    throw error;
  }
};

module.exports = {
  TEMPLATE_TITLE_COLLATION,
  getTemplatesByServer,
  getTemplateByName,
  getTemplateById,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  getTemplateNames,
  migrateTemplatesFromFiles
};
