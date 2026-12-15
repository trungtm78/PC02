const { test } = require('node:test');
const assert = require('node:assert/strict');
const { upperDrive } = require('./drive.cjs');

test('a lower case drive letter is raised, so Vitest sees one copy of itself', () => {
  assert.equal(upperDrive('c:\\work\\repo'), 'C:\\work\\repo');
});

test('a path that needs no change is returned as it is', () => {
  assert.equal(upperDrive('C:\\work\\repo'), 'C:\\work\\repo');
  assert.equal(upperDrive('/home/ci/repo'), '/home/ci/repo');
});
