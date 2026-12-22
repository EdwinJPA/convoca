const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const SOURCE = path.join(__dirname, '../../src');
const REQUIRE_PATTERN = /require\((['"])([^'"]+)\1\)/g;
const FRAMEWORKS = new Set(['discord.js', 'mongoose', 'express']);

const toPosix = (file) => path.relative(SOURCE, file).split(path.sep).join('/');

const files = fs.readdirSync(SOURCE, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith('.js'))
  .map((entry) => path.join(entry.parentPath, entry.name));

const graph = new Map(files.map((file) => {
  const specifiers = [...fs.readFileSync(file, 'utf8').matchAll(REQUIRE_PATTERN)].map((match) => match[2]);
  return [toPosix(file), {
    packages: specifiers.filter((specifier) => !specifier.startsWith('.')),
    internal: specifiers
      .filter((specifier) => specifier.startsWith('.'))
      .map((specifier) => toPosix(require.resolve(path.resolve(path.dirname(file), specifier)))),
  }];
}));

const layerOf = (file) => file.match(/^features\/[^/]+\/([^/]+)\//)?.[1];

const violations = (isSource, isForbidden) => [...graph]
  .filter(([file]) => isSource(file))
  .flatMap(([file, { internal }]) => internal.filter(isForbidden).map((target) => `${file} -> ${target}`));

test('el dominio no depende de frameworks ni de capas externas', () => {
  const domain = [...graph].filter(([file]) => layerOf(file) === 'domain');
  assert.ok(domain.length > 0);
  for (const [file, { packages }] of domain) {
    assert.deepEqual(packages.filter((name) => FRAMEWORKS.has(name)), [], file);
  }
  assert.deepEqual(violations(
    (file) => layerOf(file) === 'domain',
    (target) => layerOf(target) !== undefined && layerOf(target) !== 'domain',
  ), []);
});

test('la infraestructura no conoce la aplicación ni la presentación', () => {
  assert.deepEqual(violations(
    (file) => layerOf(file) === 'infrastructure',
    (target) => ['application', 'presentation', 'rendering'].includes(layerOf(target)),
  ), []);
});

test('la aplicación no depende de la presentación', () => {
  assert.deepEqual(violations(
    (file) => layerOf(file) === 'application',
    (target) => layerOf(target) === 'presentation',
  ), []);
});

test('shared y features no dependen del arranque ni shared de las features', () => {
  assert.deepEqual(violations((file) => !file.startsWith('app/') && file !== 'index.js', (target) => target.startsWith('app/')), []);
  assert.deepEqual(violations((file) => file.startsWith('shared/'), (target) => target.startsWith('features/')), []);
});

test('no hay dependencias circulares', () => {
  const visited = new Set();
  const visit = (file, trail) => {
    assert.ok(!trail.includes(file), [...trail, file].join(' -> '));
    if (visited.has(file)) return;
    for (const target of graph.get(file)?.internal ?? []) visit(target, [...trail, file]);
    visited.add(file);
  };
  for (const file of graph.keys()) visit(file, []);
});
