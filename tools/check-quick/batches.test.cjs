// `node --test tools/check-quick/batches.test.cjs`
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { batches } = require('./batches.cjs');

test('every file is in exactly one batch, in order, and no batch passes the limit', () => {
  const files = Array.from({ length: 2000 }, (_, i) => `src/module-${i}/some-rather-long-file-name.service.spec.ts`);
  const groups = batches(files);
  assert.deepEqual(groups.flat(), files);
  assert.ok(groups.length > 1);
  for (const group of groups) assert.ok(group.join(' ').length <= 24000);
});

test('a single file longer than the limit is still passed, alone', () => {
  assert.deepEqual(batches(['aaaa', 'b'.repeat(20), 'c'], 10), [['aaaa'], ['b'.repeat(20)], ['c']]);
});

test('no file, no batch', () => {
  assert.deepEqual(batches([]), []);
});
