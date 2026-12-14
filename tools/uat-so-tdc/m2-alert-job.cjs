/**
 * One run of the alert job of the register, as a process of its own: the daily job has no HTTP door (it is a cron at
 * 07:00), so the application context is started and `StayAlertDispatchService.run(now)` is called, which is what the
 * cron calls. Run by the milestone-2 runner with cwd = backend and ts-node registered (see m2-jobs.cjs).
 *
 *   node ... m2-alert-job.cjs --now 2026-12-01T07:00:00+07:00 [--entries id1,id2] [--start-at <epoch ms>]
 *
 * --entries   the run is limited to these entries (the same limit the run after a command uses)
 * --start-at  wait until this real instant before the run: two processes then start the run together
 *
 * Prints one line `RESULT <json>`.
 */
const path = require('node:path');
const L = require('./lib.cjs');

const argv = process.argv.slice(2);
const valueOf = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
const fromBackend = (request) => require(require.resolve(request, { paths: [L.BACKEND] }));

(async () => {
  const db = L.database(); // refuses anything but a local scratch database
  process.env.DATABASE_URL = db.url;
  const { NestFactory } = fromBackend('@nestjs/core');
  const { AppModule } = require(path.join(L.BACKEND, 'src/app.module'));
  const { StayAlertDispatchService } = require(path.join(L.BACKEND, 'src/stay-register/stay-alerts/stay-alert.dispatch'));
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  const service = app.get(StayAlertDispatchService, { strict: false });
  const startAt = Number(valueOf('--start-at') || 0);
  if (startAt) await L.sleep(Math.max(0, startAt - performance.timeOrigin - performance.now()));
  const now = new Date(valueOf('--now') || Date.now());
  const entryIds = valueOf('--entries')?.split(',');
  const run = await service.run(now, entryIds ? { entryIds } : {});
  console.log(`RESULT ${JSON.stringify(run)}`);
  await app.close();
  process.exit(0);
})().catch((err) => {
  console.error(String(err?.stack ?? err).split('\n').slice(0, 8).join('\n'));
  process.exit(1);
});
