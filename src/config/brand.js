const BRAND = Object.freeze({
  name: 'Convoca',
  author: 'Edwin J. Páez',
  repositoryUrl: 'https://github.com/EdwinJPA/convoca',
  profileUrl: 'https://www.linkedin.com/in/edwinjpa/',
});

const getBrandIcon = () => String(process.env.BRAND_ICON_URL ?? '').trim() || undefined;

const brandAuthor = (url = BRAND.repositoryUrl) => ({ name: BRAND.name, iconURL: getBrandIcon(), url });

const brandFooter = (detail) => ({
  text: detail ? `${BRAND.name} · ${detail}` : `${BRAND.name} · Creado por ${BRAND.author}`,
  iconURL: getBrandIcon(),
});

const buildSupportFields = () => {
  const ownerId = String(process.env.BOT_OWNER_ID ?? '').trim();
  return ownerId ? [{ name: '👤 Soporte', value: `<@${ownerId}>`, inline: true }] : [];
};

module.exports = { BRAND, getBrandIcon, brandAuthor, brandFooter, buildSupportFields };
