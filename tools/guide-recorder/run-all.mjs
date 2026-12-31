/**
 * CLI tạo clip hướng dẫn.
 *   node tools/guide-recorder/run-all.mjs              # tất cả clip
 *   node tools/guide-recorder/run-all.mjs --only=01    # chỉ clip có slug bắt đầu 01
 *   node tools/guide-recorder/run-all.mjs --keep-work  # giữ file tạm (.work) để debug
 *
 *
 * Optional, all additive (unset = the defaults of guide.config.mjs):
 *   --out=<dir>            one folder for the mp4, the vtt and the poster   (GUIDE_OUT_DIR)
 *   --base-url=<url>       the web application                              (GUIDE_BASE_URL)
 *   --api-url=<url>        the API, with /api/v1                            (GUIDE_API_URL)
 *   --viewport=1366x768    recorded size                                    (GUIDE_VIEWPORT)
 *   --sub-band=84          band under the screen for the subtitles          (GUIDE_SUB_BAND)
 * Clips made of scenes (a storyboard that exports `scenes`, see lib/scenes.mjs):
 *   --scene=03,04          record only these scenes (kept in .work), then assemble if every scene is there
 *   --assemble             record nothing, assemble the scenes already recorded
 *
 * Yêu cầu: app đang chạy (backend :3000, frontend :5173) — xem README.
 */
const args = process.argv.slice(2);
const flag = (name) => (args.find((a) => a.startsWith(`--${name}=`)) || '').split('=').slice(1).join('=');
// The flags become environment variables BEFORE the configuration module is loaded (it reads them once).
for (const [name, env] of [['out', 'GUIDE_OUT_DIR'], ['base-url', 'GUIDE_BASE_URL'], ['api-url', 'GUIDE_API_URL'], ['viewport', 'GUIDE_VIEWPORT'], ['sub-band', 'GUIDE_SUB_BAND']]) {
  if (flag(name)) process.env[env] = flag(name);
}
const { BOARDS, findBoard } = await import('./storyboards/index.mjs');
const { runClip } = await import('./lib/runner.mjs');
const { runSceneClip } = await import('./lib/scenes.mjs');
const { APP } = await import('./guide.config.mjs');

const only = (args.find((a) => a.startsWith('--only=')) || '').split('=')[1];
const keepWork = args.includes('--keep-work');
const scenes = flag('scene') ? flag('scene').split(',').map((x) => x.trim()) : null;
const assembleOnly = args.includes('--assemble');

async function preflight() {
  try {
    const r = await fetch(`${APP.apiURL}/health`, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`health HTTP ${r.status}`);
  } catch (e) {
    console.error(`\n[preflight] Không gọi được ${APP.apiURL}/health — app chưa chạy?\n  ${e.message}\n  Hãy chạy backend + frontend trước. Xem tools/guide-recorder/README.md\n`);
    process.exit(2);
  }
}

async function main() {
  await preflight();
  const boards = only
    ? only.split(',').map((s) => findBoard(s.trim())).filter(Boolean)
    : BOARDS;
  if (!boards.length) {
    console.error(`Không tìm thấy clip khớp --only=${only}`);
    process.exit(1);
  }
  const results = [];
  for (const b of boards) {
    results.push(b.scenes ? await runSceneClip(b, { scenes, assembleOnly }) : await runClip(b, { keepWork }));
  }
  console.log('\n===== KẾT QUẢ =====');
  for (const r of results) {
    console.log(`  ${r.slug}: ${r.cues} câu | tiếng ${r.hasTts ? 'CÓ' : 'KHÔNG'} | ${r.mp4}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
