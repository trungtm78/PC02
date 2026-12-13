// On Windows a shell may hand over `c:\...` while modules resolve as `C:\...`; Vitest then loads a second copy of
// itself and every test file fails with "failed to find the runner".
function upperDrive(path) {
  return path.replace(/^[a-z]:/, (drive) => drive.toUpperCase());
}

module.exports = { upperDrive };
