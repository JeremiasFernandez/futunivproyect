import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { APP_NAME, APP_VERSION } from '../src/core/constants.js';

test('la version de los creditos coincide con package.json', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(APP_VERSION, pkg.version);
});

test('el nombre de la app es Futuniv', () => {
  assert.equal(APP_NAME, 'Futuniv');
});
