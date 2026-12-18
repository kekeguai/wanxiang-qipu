import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { resolveInside } from './path-containment.mjs';

const root = path.resolve('site/dist');

test('keeps ordinary URL paths under the static root', () => {
  assert.equal(resolveInside(root, '/index.html'), path.join(root, 'index.html'));
  assert.equal(resolveInside(root, 'data/comps.json'), path.join(root, 'data/comps.json'));
  assert.equal(resolveInside(root, '/'), root);
});

test('rejects traversal and sibling paths that share the root prefix', () => {
  assert.equal(resolveInside(root, '../dist-private/secret.txt'), null);
  assert.equal(resolveInside(root, '../../outside.txt'), null);
  assert.equal(resolveInside(root, 'nested/../../outside.txt'), null);
});
