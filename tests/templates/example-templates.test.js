const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { parseTemplateImport } = require('../../src/features/templates/domain/template-transfer');
const { loadKnownEmojiIds } = require('../../src/features/weapons/application/weapon-service');

const DIRECTORY = path.join(__dirname, '../../examples/templates');

for (const file of fs.readdirSync(DIRECTORY)) {
  test(`${file} se puede importar y no contiene datos de un servidor`, () => {
    const content = fs.readFileSync(path.join(DIRECTORY, file), 'utf8');
    const template = parseTemplateImport(content, path.parse(file).name);
    assert.ok(Object.keys(template.weapons).length > 0);
    assert.deepEqual(JSON.parse(content).roles, []);
    assert.doesNotMatch(content, /discordapp|discord\.com/);
  });
}

for (const file of fs.readdirSync(DIRECTORY)) {
  test(`${file} solo usa emojis del catálogo`, () => {
    const content = fs.readFileSync(path.join(DIRECTORY, file), 'utf8');
    const known = loadKnownEmojiIds();
    const unknown = (content.match(/\d{17,20}/g) || []).filter((id) => !known.has(id));
    assert.deepEqual(unknown, []);
  });
}
