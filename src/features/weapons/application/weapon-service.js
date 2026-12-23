const Weapon = require('../infrastructure/weapon.model');
const { loadAllCatalogs, loadWeapons } = require('../infrastructure/weapon-catalog');
const { createEmojiTranslator, translateEmojis } = require('../domain/emoji-translation');
const { createLogger } = require('../../../shared/logger');

const logger = createLogger('weapons');

const getCurrentCatalog = () => (loadWeapons()?.weapons || {});

const catalogWeapon = (category, group, weapon) => ({
  emojiId: String(weapon.emoji || weapon.emojiId || '').trim(),
  name: String(weapon.name || '').trim(),
  units: Number.parseInt(weapon.units ?? weapon.quantity, 10) || 1,
  image: String(weapon.image || ''),
  url: String(weapon.url || weapon.link || ''),
  category,
  categoryDisplayName: String(group.displayName || category),
  categoryDefaultEmoji: String(group.defaultEmoji || ''),
  sendBuildToPrivate: weapon.private !== false,
  isActive: true,
});

const flattenCurrentCatalog = () => Object.entries(getCurrentCatalog()).flatMap(([category, group]) =>
  (group?.data || []).map((weapon) => catalogWeapon(category, group, weapon)));

const getAllWeapons = async () => {
  try {
    const weapons = await Weapon.find({ isActive: true }).sort({ category: 1, name: 1 });
    return weapons;
  } catch (error) {
    logger.error('Error en getAllWeapons:', error);
    throw error;
  }
};

const getWeaponsByCategory = async (category) => {
  try {
    const group = getCurrentCatalog()[String(category)];
    if (!group) return [];
    return (group.data || [])
      .map((weapon) => catalogWeapon(String(category), group, weapon))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  } catch (error) {
    logger.error('Error en getWeaponsByCategory:', error);
    throw error;
  }
};

const getWeaponCategories = async () => {
  try {
    return Object.entries(getCurrentCatalog())
      .map(([key, group]) => ({
        key,
        displayName: group?.displayName || key,
        defaultEmoji: String(group?.defaultEmoji || ''),
      }))
      .sort((a, b) => String(a.displayName).localeCompare(String(b.displayName), 'es'));
  } catch (error) {
    logger.error('Error en getWeaponCategories:', error);
    throw error;
  }
};

const getWeaponByEmojiId = async (emojiId) => {
  try {
    return flattenCurrentCatalog().find((weapon) => weapon.emojiId === String(emojiId)) || null;
  } catch (error) {
    logger.error('Error en getWeaponByEmojiId:', error);
    throw error;
  }
};

const cleanValue = (value, maxLength) => String(value || '').trim().slice(0, maxLength);

const buildSeedOperation = (categoryKey, category, weapon) => {
  const emojiId = cleanValue(weapon.emoji || weapon.emojiId);
  const name = cleanValue(weapon.name, 100);
  if (!emojiId || !name) throw new Error(`Arma incompleta en ${categoryKey}: ${JSON.stringify(weapon)}`);
  return {
    updateOne: {
      filter: { emojiId },
      update: {
        $setOnInsert: {
          emojiId,
          name,
          category: categoryKey.slice(0, 50),
          categoryDisplayName: category.displayName.slice(0, 100),
          categoryDefaultEmoji: String(category.defaultEmoji).slice(0, 50),
          image: cleanValue(weapon.image, 500),
          url: cleanValue(weapon.url, 500),
          sendBuildToPrivate: true,
          isActive: true,
          createdAt: new Date(),
        },
      },
      upsert: true,
    },
  };
};

const buildCategoryOperations = ([categoryKey, category]) => {
  if (!category?.displayName || !category.defaultEmoji) {
    throw new Error(`La categoría ${categoryKey} no tiene displayName o defaultEmoji`);
  }
  return (category.data || []).map((weapon) => buildSeedOperation(categoryKey, category, weapon));
};

const buildWeaponSeedOps = (catalog) => {
  const ops = Object.entries(catalog?.weapons || {}).flatMap(buildCategoryOperations);
  if (ops.length === 0) throw new Error('El catálogo de armas está vacío');
  const emojiIds = ops.map(({ updateOne }) => updateOne.filter.emojiId);
  const repeated = emojiIds.find((emojiId, index) => emojiIds.indexOf(emojiId) !== index);
  if (repeated) throw new Error(`emojiId repetido en el catálogo: ${repeated}`);
  return { ops, emojiIds };
};

const loadKnownEmojiIds = () => new Set(loadAllCatalogs().flatMap((catalog) => buildWeaponSeedOps(catalog).emojiIds));

const adaptEmojisToCurrentCatalog = (weapons) => translateEmojis(
  weapons,
  createEmojiTranslator({ current: loadWeapons(), known: loadAllCatalogs() }),
);

const seedWeaponsFromCatalog = async () => {
  const { ops, emojiIds } = buildWeaponSeedOps(loadWeapons());

  const res = await Weapon.bulkWrite(ops, { ordered: false });
  const inserted = res.upsertedCount || 0;

  const knownIds = [...loadKnownEmojiIds()];
  const [obsolete, recovered] = await Promise.all([
    Weapon.updateMany(
      { emojiId: { $nin: knownIds }, isActive: true },
      { $set: { isActive: false } },
    ),
    Weapon.updateMany(
      { emojiId: { $in: emojiIds }, isActive: false },
      { $set: { isActive: true } },
    ),
  ]);

  const deactivated = obsolete.modifiedCount || 0;
  const reactivated = recovered.modifiedCount || 0;
  return {
    total: emojiIds.length,
    inserted,
    existing: emojiIds.length - inserted,
    deactivated,
    reactivated,
  };
};

module.exports = {
  adaptEmojisToCurrentCatalog,
  getAllWeapons,
  getWeaponsByCategory,
  getWeaponCategories,
  getWeaponByEmojiId,
  buildWeaponSeedOps,
  loadKnownEmojiIds,
  seedWeaponsFromCatalog,
};
