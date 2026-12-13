// `node tools/check-quick/run.cjs lint|test`: lint, or run the related tests of, the files changed since the base.
// Nothing changed on a side means nothing to do on that side (exit 0). Any failure exits non-zero.
const { spawnSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { batches } = require('./batches.cjs');
const { changedFiles, sideFiles } = require('./changed.cjs');
const { upperDrive } = require('./drive.cjs');

const mode = process.argv[2];
if (mode !== 'lint' && mode !== 'test') {
  console.error('usage: run.cjs lint|test');
  process.exit(2);
}

const root = upperDrive(join(__dirname, '..', '..'));
// The tools are run by their own entry script with node, not through npx and a shell: on Windows a shell command line
// stops at 8 191 characters, which a branch of some two hundred changed files passes.
const bins = {
  eslint: ['node_modules', 'eslint', 'bin', 'eslint.js'],
  jest: ['node_modules', 'jest', 'bin', 'jest.js'],
  vitest: ['node_modules', 'vitest', 'vitest.mjs'],
};
const commands = {
  lint: {
    backend: (files) => ['eslint', '--max-warnings=0', ...files],
    frontend: (files) => ['eslint', '--max-warnings=0', ...files],
  },
  test: {
    backend: (files) => ['jest', '--findRelatedTests', ...files, '--no-coverage', '--passWithNoTests'],
    frontend: (files) => ['vitest', 'related', ...files, '--run', '--passWithNoTests'],
  },
};

console.log(`check:quick ${mode}: base ${changedFiles().base}`);
let failed = false;
for (const side of ['backend', 'frontend']) {
  const files = sideFiles(side).filter((f) => existsSync(join(root, side, f)));
  if (files.length === 0) {
    console.log(`  ${side}: no changed source files`);
    continue;
  }
  console.log(`  ${side}: ${files.length} changed file(s)`);
  for (const batch of batches(files)) {
    const [tool, ...args] = commands[mode][side](batch);
    const result = spawnSync(process.execPath, [join(root, side, ...bins[tool]), ...args], { cwd: join(root, side), stdio: 'inherit' });
    if (result.status !== 0) failed = true;
  }
}
process.exit(failed ? 1 : 0);
