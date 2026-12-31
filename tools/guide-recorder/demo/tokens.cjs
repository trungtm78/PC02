/**
 * Sessions of the demo people, kept for a few minutes in the ignored work folder. The sign-in route answers 429
 * after about ten sign-ins a minute, and a recording signs in for every scene and every preparation call; without
 * this a clip of ten scenes cannot be recorded in one go.
 */
const fs = require('node:fs');
const path = require('node:path');

const FILE = path.join(__dirname, '../.work/tokens.json');
const TTL_MS = 6 * 60 * 1000;

function read() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return {}; }
}

/** @param signIn  async (username) => ({ accessToken, refreshToken }) */
async function session(apiUrl, username, signIn) {
  const key = `${apiUrl}|${username}`;
  const all = read();
  const hit = all[key];
  if (hit && Date.now() - hit.at < TTL_MS) return hit;
  const fresh = { ...(await signIn(username)), at: Date.now() };
  const again = read();
  again[key] = fresh;
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(again));
  return fresh;
}

module.exports = { session };
