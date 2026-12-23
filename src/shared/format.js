const LOCALE = 'es-CO';

const formatNumber = (value) => new Intl.NumberFormat(LOCALE).format(value);

const pluralize = (count, singular, plural) => `${formatNumber(count)} ${count === 1 ? singular : plural}`;

module.exports = { formatNumber, pluralize };
