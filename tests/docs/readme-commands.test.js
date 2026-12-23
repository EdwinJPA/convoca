const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { getCommandDefinitions } = require('../../src/app/commands');

const SUBCOMMAND = 1;
const readme = fs.readFileSync(path.join(__dirname, '../../README.md'), 'utf8');

const usages = getCommandDefinitions().flatMap(({ name, options = [] }) => {
  const subcommands = options.filter(({ type }) => type === SUBCOMMAND);
  if (subcommands.length === 0) return [{ usage: `/${name}`, options }];
  return subcommands.map((subcommand) => ({ usage: `/${name} ${subcommand.name}`, options: subcommand.options || [] }));
});

for (const { usage, options } of usages) {
  test(`el README documenta ${usage} y sus opciones`, () => {
    const required = options.filter((option) => option.required).map((option) => `<${option.name}>`);
    assert.ok(readme.includes(`| \`${[usage, ...required].join(' ')}`), `Falta la fila de ${usage}`);
    for (const { name, required: isRequired } of options) {
      if (!isRequired) assert.ok(readme.includes(`[${name}]`) || readme.includes(`| \`${name}\` |`), `Falta la opción ${name}`);
    }
  });
}
