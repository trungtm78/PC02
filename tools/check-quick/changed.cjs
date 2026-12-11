// The files changed since the base of the quick check, for `npm run check:quick` (sdlc gate).
// Base: the nearest tag of the process (plan-approved*, module-done-*, release-candidate*, system-approved) reachable
// from HEAD; when there is none yet, the merge-base with origin/main. Working-tree and untracked files are included.
const { execFileSync } = require('node:child_process');

const git = (...args) => {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};

function base() {
  const tag = git('describe', '--tags', '--abbrev=0', '--match', 'plan-approved*', '--match', 'module-done-*', '--match', 'release-candidate*', '--match', 'system-approved');
  if (tag) return tag;
  return git('merge-base', 'HEAD', 'origin/main') || 'HEAD';
}

function changedFiles() {
  const from = base();
  const lines = [
    ...git('diff', '--name-only', '--diff-filter=ACMR', from, 'HEAD').split('\n'),
    ...git('diff', '--name-only', '--diff-filter=ACMR', 'HEAD').split('\n'),
    ...git('ls-files', '--others', '--exclude-standard', 'backend/src', 'frontend/src').split('\n'),
  ];
  return { base: from, files: [...new Set(lines.map((l) => l.trim()).filter(Boolean))] };
}

/** Changed source files of one side (`backend` or `frontend`), relative to that side's folder. */
function sideFiles(side) {
  const { files } = changedFiles();
  const prefix = `${side}/src/`;
  return files.filter((f) => f.startsWith(prefix) && /[.]tsx?$/.test(f)).map((f) => f.slice(side.length + 1));
}

module.exports = { changedFiles, sideFiles };
