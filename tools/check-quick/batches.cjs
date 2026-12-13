// Splits a file list into groups short enough for one process command line (Windows: 32 767 characters in all).
const MAX_CHARS = 24000;

function batches(files, maxChars = MAX_CHARS) {
  const groups = [];
  let length = 0;
  for (const file of files) {
    if (groups.length === 0 || length + file.length + 1 > maxChars) {
      groups.push([]);
      length = 0;
    }
    groups[groups.length - 1].push(file);
    length += file.length + 1;
  }
  return groups;
}

module.exports = { batches };
