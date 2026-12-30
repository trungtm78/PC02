/**
 * Keeps one backend of the run database listening, so the other scripts of this folder do not each start one.
 *
 *   node tools/uat-don-vi/server.cjs        (Ctrl+C or killing the task stops it)
 */
const L = require('./lib.cjs');

(async () => {
  const s = await L.server();
  console.log(`backend of ${L.RUN_DB} on ${s.base}; log ${s.log ?? '(already running)'}`);
  const end = () => {
    s.stop();
    process.exit(0);
  };
  process.on('SIGINT', end);
  process.on('SIGTERM', end);
  setInterval(() => {}, 60000);
})().catch((err) => {
  console.error(String(err?.message ?? err));
  process.exit(1);
});
