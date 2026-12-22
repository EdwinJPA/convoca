const Weapon = require('../infrastructure/weapon.model');
const { loadWeapons, PROD_FILE, DEV_FILE } = require('../infrastructure/weapon-catalog');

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
    console.error('[ERROR] Error en getAllWeapons:', error);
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
    console.error('[ERROR] Error en getWeaponsByCategory:', error);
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
    console.error('[ERROR] Error en getWeaponCategories:', error);
    throw error;
  }
};

const getWeaponByEmojiId = async (emojiId) => {
  try {
    return flattenCurrentCatalog().find((weapon) => weapon.emojiId === String(emojiId)) || null;
  } catch (error) {
    console.error('[ERROR] Error en getWeaponByEmojiId:', error);
    throw error;
  }
};

const getWeaponsByEmojiIds = async (emojiIds) => {
  try {
    const requested = new Set((emojiIds || []).map(String));
    return flattenCurrentCatalog().filter((weapon) => requested.has(weapon.emojiId));
  } catch (error) {
    console.error('[ERROR] Error en getWeaponsByEmojiIds:', error);
    throw error;
  }
};

const createWeapon = async (weaponData) => {
  try {
    const weapon = new Weapon(weaponData);
    const savedWeapon = await weapon.save();
    return savedWeapon;
  } catch (error) {
    console.error('[ERROR] Error en createWeapon:', error);
    throw error;
  }
};

const updateWeapon = async (emojiId, updateData) => {
  try {
    const weapon = await Weapon.findOneAndUpdate(
      { emojiId },
      { ...updateData, updatedAt: Date.now() },
      { new: true }
    );
    return weapon;
  } catch (error) {
    console.error('[ERROR] Error en updateWeapon:', error);
    throw error;
  }
};

const deleteWeapon = async (emojiId) => {
  try {
    const weapon = await Weapon.findOneAndUpdate(
      { emojiId },
      { isActive: false, updatedAt: Date.now() },
      { new: true }
    );
    return weapon;
  } catch (error) {
    console.error('[ERROR] Error en deleteWeapon:', error);
    throw error;
  }
};

const escapeRegex = (texto) => String(texto).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const searchWeapons = async (searchTerm) => {
  try {
    const weapons = await Weapon.find({
      name: { $regex: escapeRegex(searchTerm), $options: 'i' },
      isActive: true
    }).sort({ category: 1, name: 1 });
    return weapons;
  } catch (error) {
    console.error('[ERROR] Error en searchWeapons:', error);
    throw error;
  }
};

const buildWeaponSeedOps = (catalogo) => {
  const grupos = (catalogo && catalogo.weapons) || {};
  const ops = [];
  const emojiIds = [];
  const vistos = new Set();

  for (const [categoryKey, categoryData] of Object.entries(grupos)) {
    if (!categoryData || !categoryData.displayName || !categoryData.defaultEmoji) {
      throw new Error(`La categoría ${categoryKey} no tiene displayName o defaultEmoji`);
    }

    for (const arma of categoryData.data || []) {
      const emojiId = String(arma.emoji || arma.emojiId || "").trim();
      const name = String(arma.name || "").trim();
      if (!emojiId || !name) {
        throw new Error(`Arma incompleta en ${categoryKey}: ${JSON.stringify(arma)}`);
      }
      if (vistos.has(emojiId)) {
        throw new Error(`emojiId repetido en el catálogo: ${emojiId} (${name})`);
      }
      vistos.add(emojiId);
      emojiIds.push(emojiId);

      ops.push({
        updateOne: {
          filter: { emojiId },
          update: {
            $setOnInsert: {
              emojiId,
              name: name.substring(0, 100),
              category: categoryKey.substring(0, 50),
              categoryDisplayName: categoryData.displayName.substring(0, 100),
              categoryDefaultEmoji: String(categoryData.defaultEmoji).substring(0, 50),
              image: String(arma.image || "").substring(0, 500),
              url: String(arma.url || "").substring(0, 500),
              sendBuildToPrivate: true,
              isActive: true,
              createdAt: new Date(),
            },
          },
          upsert: true,
        },
      });
    }
  }

  if (ops.length === 0) throw new Error("El catálogo de armas está vacío");
  return { ops, emojiIds };
};

const loadKnownEmojiIds = () => {
  const fs = require('fs');
  const path = require('path');
  const conocidos = new Set();

  for (const file of [PROD_FILE, DEV_FILE]) {
    const ruta = path.join(__dirname, '../data', file);
    try {
      if (!fs.existsSync(ruta)) continue;
      for (const id of buildWeaponSeedOps(JSON.parse(fs.readFileSync(ruta, 'utf8'))).emojiIds) {
        conocidos.add(id);
      }
    } catch (e) {
      console.error(`[WARN] No se pudo leer el catálogo ${file}:`, e?.message);
    }
  }

  return conocidos;
};

const seedWeaponsFromCatalog = async () => {
  const { ops, emojiIds } = buildWeaponSeedOps(loadWeapons());

  const res = await Weapon.bulkWrite(ops, { ordered: false });
  const insertadas = res.upsertedCount || 0;

  const conocidos = [...loadKnownEmojiIds()];
  const [obsoletas, recuperadas] = await Promise.all([
    Weapon.updateMany(
      { emojiId: { $nin: conocidos }, isActive: true },
      { $set: { isActive: false } },
    ),
    Weapon.updateMany(
      { emojiId: { $in: emojiIds }, isActive: false },
      { $set: { isActive: true } },
    ),
  ]);

  const desactivadas = obsoletas.modifiedCount || 0;
  const reactivadas = recuperadas.modifiedCount || 0;
  if (desactivadas > 0) {
    console.log(`[INFO] ${desactivadas} arma(s) fuera del catálogo desactivadas.`);
  }
  if (reactivadas > 0) {
    console.log(`[INFO] ${reactivadas} arma(s) reactivadas al volver al catálogo.`);
  }

  return {
    total: emojiIds.length,
    insertadas,
    existentes: emojiIds.length - insertadas,
    desactivadas,
    reactivadas,
  };
};

module.exports = {
  getAllWeapons,
  getWeaponsByCategory,
  getWeaponCategories,
  getWeaponByEmojiId,
  getWeaponsByEmojiIds,
  createWeapon,
  updateWeapon,
  deleteWeapon,
  searchWeapons,
  buildWeaponSeedOps,
  loadKnownEmojiIds,
  seedWeaponsFromCatalog,
};
