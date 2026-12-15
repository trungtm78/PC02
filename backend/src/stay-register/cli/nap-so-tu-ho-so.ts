/**
 * Loads the stay registers from the records already in Tạm đình chỉ or Đình chỉ ("Nạp dữ liệu đang có", SPEC BR-28, L10).
 * A record in that status without an ACTIVE entry in its register gets one, of source "Dữ liệu cũ"; see
 * `stay-backfill.ts` for what the entry takes from the record and what is never written.
 *
 * DRY RUN by default: it reads the database, prints the entries it would create by kind, what the records lack (decision
 * number, decision date, classification, team, status before), how many of the entries have no limitation until the
 * classification is added, and 20 example rows. It writes NOTHING.
 *
 * `--that` writes, and STOPS first: without `--xac-nhan <N>` it prints the dry run and asks to run again with the number
 * of entries it showed. N must equal what the database says now, so the run that writes is the run that was read. A write
 * needs `--nguoi-thuc-hien <admin>` (the load is recorded as theirs) and a database on this machine (a remote host needs
 * `--cho-phep-may-chu-tu-xa`).
 *
 * `--hoan-tac <batchId>` undoes a load: the entries of that batch nobody has worked on since are deleted, the others are
 * left and listed. It is a dry run too until `--that --xac-nhan <N>` (N = the entries it would delete).
 *
 * A second run creates nothing. The run is also the check after every run of the legacy-migration CLI (BR-28, AC-117),
 * which writes `status` straight onto the records (as-is, H14): a record now in TĐC/ĐC with no entry gets one; an entry
 * in force whose record has left that status (or was deleted) is LISTED under "Lệch với hồ sơ gốc" and never closed by
 * this tool. The administrator closes it ("Đóng do đối soát", with a reason) or puts the record right, then runs again;
 * an entry closed that way gives its record a new entry on the next run (AC-122). Runbook:
 * docs/runbooks/so-tdc-doi-soat-sau-di-tru.md.
 *
 * On the server (after `set -a && . ./.env && set +a`, from /home/pc02/current/backend):
 *   node dist/src/stay-register/cli/nap-so-tu-ho-so.js                                       # dry run
 *   node dist/src/stay-register/cli/nap-so-tu-ho-so.js --that --nguoi-thuc-hien <admin>      # shows, stops
 *   node dist/src/stay-register/cli/nap-so-tu-ho-so.js --that --nguoi-thuc-hien <admin> --xac-nhan <N>
 *   node dist/src/stay-register/cli/nap-so-tu-ho-so.js --hoan-tac <batchId> --that --nguoi-thuc-hien <admin> --xac-nhan <N>
 * From the sources: `npm run stay:nap-so -- <the same arguments>`.
 */
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { ROLE_NAMES } from '../../common/constants/role.constants';
import {
  BACKFILL_KIND,
  BACKFILL_KINDS,
  BackfillRefusal,
  type DivergingEntry,
  planBackfill,
  runBackfill,
  undoBackfill,
  type BackfillCandidate,
  type BackfillKind,
  type BackfillPlan,
  type BackfillRunResult,
  type BackfillScope,
  type BackfillUndoResult,
} from '../stay-backfill';

export const REAL_RUN_FLAG = '--that';

/** What the operator reads. One place, so the wording is never scattered through the logic. */
export const MESSAGES = {
  titleDry: '=== Nạp sổ Tạm đình chỉ / Đình chỉ từ hồ sơ — CHẠY THỬ ===',
  titleRun: '=== Nạp sổ Tạm đình chỉ / Đình chỉ từ hồ sơ ===',
  titleUndo: (batchId: string) => `=== Hoàn tác lượt nạp ${batchId} ===`,
  kindLabel: {
    [BACKFILL_KIND.INCIDENT_SUSPENSION]:
      'Vụ việc Tạm đình chỉ (Sổ Tạm đình chỉ)',
    [BACKFILL_KIND.CASE_SUSPENSION]: 'Vụ án Tạm đình chỉ (Sổ Tạm đình chỉ)',
    [BACKFILL_KIND.CASE_DISCONTINUATION]: 'Vụ án Đình chỉ (Sổ Đình chỉ)',
  } satisfies Record<BackfillKind, string>,
  toCreate: (total: number) => `Bản ghi sẽ tạo: ${total}`,
  byKind: (label: string, count: number) => `  ${label}: ${count}`,
  lacksHeader: 'Hồ sơ còn thiếu (theo loại):',
  lacks: (label: string, k: BackfillPlan['kinds'][number]) =>
    `  ${label}: thiếu số QĐ ${k.missingDecisionNumber}, thiếu ngày QĐ ${k.missingDecisionDate}, thiếu phân loại ${k.missingClassification}, không có tổ ${k.withoutTeam}, không có trạng thái trước ${k.withoutPreviousStatus}`,
  noLimitation: (n: number, m: number) =>
    `${n}/${m} bản ghi nạp chưa có thời hiệu cho tới khi bổ sung phân loại.`,
  sampleHeader: (shown: number) => `${shown} dòng mẫu:`,
  divergingHeader: (n: number) =>
    `Lệch với hồ sơ gốc: ${n} bản ghi đang hiệu lực mà hồ sơ không còn ở trạng thái của sổ (KHÔNG tự đóng).`,
  divergingRow: (d: DivergingEntry) =>
    `  [${d.register}] ${d.code} | hồ sơ ${d.recordCode} | ${d.recordName.slice(0, 50)} | đang ở ${d.recordStatus}, sổ cần ${d.expectedStatus}`,
  divergingHow:
    'Xử lý từng dòng: quản trị viên mở bản ghi, bấm "Đóng do đối soát" kèm lý do (hoặc sửa lại trạng thái hồ sơ), rồi chạy lại công cụ này.',
  sampleRow: (c: BackfillCandidate) =>
    `  [${c.kind}] ${c.recordCode} | ${c.recordName.slice(0, 50)} | QĐ ${c.decisionNumber ?? '(trống)'} / ${c.decisionDate ?? '(trống)'} | trước: ${c.previousStatus ?? '(trống)'} | ${c.assignedTeamId ? 'có tổ' : 'không có tổ'}`,
  dryEnd:
    'CHẠY THỬ — chưa ghi gì. Đọc kỹ rồi thêm --that --nguoi-thuc-hien <admin> để ghi.',
  nothingToLoad:
    'Không có hồ sơ nào cần nạp: mọi hồ sơ đang TĐC/ĐC đã có bản ghi.',
  stopForConfirmation: (n: number) =>
    `DỪNG xin xác nhận: chưa ghi gì. Chạy lại với --xac-nhan ${n} để ghi đúng ${n} bản ghi vừa liệt kê.`,
  confirmationMismatch: (given: number, now: number) =>
    `--xac-nhan ${given} không khớp số bản ghi hiện tại (${now}). Dữ liệu đã đổi từ lần chạy thử; chạy thử lại.`,
  needActor: 'cần --nguoi-thuc-hien <tên đăng nhập của một quản trị viên>.',
  notAdmin: (name: string) =>
    `"${name}" không phải tài khoản quản trị đang hoạt động.`,
  remoteDatabase: (host: string) =>
    `cơ sở dữ liệu ở máy "${host}", không phải máy này. Chạy trên máy chủ chứa cơ sở dữ liệu, hoặc thêm --cho-phep-may-chu-tu-xa nếu thật sự cần.`,
  loaded: (r: BackfillRunResult) =>
    `Đã tạo ${r.created} bản ghi (lượt ${r.batchId ?? '-'}): Vụ việc TĐC ${r.createdByKind.INCIDENT_SUSPENSION}, Vụ án TĐC ${r.createdByKind.CASE_SUSPENSION}, Vụ án ĐC ${r.createdByKind.CASE_DISCONTINUATION}; bỏ qua ${r.skipped}.`,
  failure: (f: BackfillRunResult['failures'][number]) =>
    `  LỖI [${f.kind}] ${f.recordId}: ${f.message}`,
  undoWould: (removable: number, kept: number) =>
    `Sẽ xoá ${removable} bản ghi còn nguyên trạng; để lại ${kept} bản ghi đã bị thao tác sau khi nạp.`,
  undoKept: (code: string, why: string[]) =>
    `  để lại ${code}: ${why.join(', ')}`,
  undone: (r: BackfillUndoResult) =>
    `Đã xoá ${r.removable.length} bản ghi; để lại ${r.kept.length}.${r.batchUndone ? ' Lượt nạp đã được đánh dấu hoàn tác.' : ''}`,
  refused: (why: string) => `DỪNG: ${why}`,
} as const;

export interface CliOptions {
  apply: boolean;
  actorUsername: string | null;
  undoBatchId: string | null;
  /** `--xac-nhan <N>`: the number of entries the person read in the dry run. */
  confirmed: number | null;
  allowRemoteDatabase: boolean;
}

export interface CliDeps {
  db: PrismaClient;
  print?: (line: string) => void;
  /** The connection string the client was made from: a write is refused unless it is on this machine. */
  databaseUrl?: string | null;
  /** Limits the load to these records (the specs; a rerun for corrected records). */
  scope?: BackfillScope;
  now?: Date;
}

export interface CliResult {
  /** 0 done (or dry run), 1 refused or failed, 2 stopped to ask for the confirmation. */
  exitCode: 0 | 1 | 2;
  refused: string | null;
  plan: BackfillPlan | null;
  run: BackfillRunResult | null;
  undo: BackfillUndoResult | null;
}

function argOf(argv: readonly string[], name: string): string | null {
  const at = argv.indexOf(name);
  return at >= 0 && argv[at + 1] && !argv[at + 1].startsWith('--')
    ? argv[at + 1]
    : null;
}

export function parseArgs(argv: readonly string[]): CliOptions {
  const confirmed = argOf(argv, '--xac-nhan');
  return {
    apply: argv.includes(REAL_RUN_FLAG),
    actorUsername: argOf(argv, '--nguoi-thuc-hien'),
    undoBatchId: argOf(argv, '--hoan-tac'),
    confirmed:
      confirmed !== null && /^\d+$/.test(confirmed) ? Number(confirmed) : null,
    allowRemoteDatabase: argv.includes('--cho-phep-may-chu-tu-xa'),
  };
}

/** The dry-run report (AC-82), line by line. */
export function formatPlanReport(plan: BackfillPlan): string[] {
  const lines = [MESSAGES.toCreate(plan.total)];
  for (const kind of BACKFILL_KINDS) {
    const summary = plan.kinds.find((k) => k.kind === kind)!;
    lines.push(MESSAGES.byKind(MESSAGES.kindLabel[kind], summary.toCreate));
  }
  lines.push(MESSAGES.lacksHeader);
  for (const kind of BACKFILL_KINDS) {
    lines.push(
      MESSAGES.lacks(
        MESSAGES.kindLabel[kind],
        plan.kinds.find((k) => k.kind === kind)!,
      ),
    );
  }
  lines.push(
    MESSAGES.noLimitation(plan.withoutLimitation.n, plan.withoutLimitation.m),
  );
  lines.push(MESSAGES.sampleHeader(plan.sample.length));
  for (const row of plan.sample) lines.push(MESSAGES.sampleRow(row));
  lines.push(MESSAGES.divergingHeader(plan.diverging.length));
  for (const row of plan.diverging) lines.push(MESSAGES.divergingRow(row));
  if (plan.diverging.length > 0) lines.push(MESSAGES.divergingHow);
  return lines;
}

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/** The host of the connection string when it is not this machine, else `null`. */
export function remoteHostOf(
  databaseUrl: string | null | undefined,
): string | null {
  if (!databaseUrl) return null;
  try {
    const { hostname } = new URL(databaseUrl);
    return LOCAL_HOSTS.has(hostname) ? null : hostname;
  } catch {
    return databaseUrl;
  }
}

export async function runNapSo(
  options: CliOptions,
  deps: CliDeps,
): Promise<CliResult> {
  const { db } = deps;
  const print = deps.print ?? ((line: string) => console.log(line));
  const result: CliResult = {
    exitCode: 0,
    refused: null,
    plan: null,
    run: null,
    undo: null,
  };
  const refuse = (why: string): CliResult => {
    print(MESSAGES.refused(why));
    return { ...result, exitCode: 1, refused: why };
  };
  const stop = (line: string): CliResult => {
    print(line);
    return { ...result, exitCode: 2 };
  };

  // A write is the one thing that needs an actor, a local database and the number read in the dry run.
  let actorId: string | null = null;
  if (options.apply) {
    const remote = options.allowRemoteDatabase
      ? null
      : remoteHostOf(deps.databaseUrl);
    if (remote) return refuse(MESSAGES.remoteDatabase(remote));
    if (!options.actorUsername) return refuse(MESSAGES.needActor);
    const actor = await db.user.findUnique({
      where: { username: options.actorUsername },
      select: { id: true, isActive: true, role: { select: { name: true } } },
    });
    if (!actor || !actor.isActive || actor.role.name !== ROLE_NAMES.ADMIN)
      return refuse(MESSAGES.notAdmin(options.actorUsername));
    actorId = actor.id;
  }

  if (options.undoBatchId)
    return undoMode(options, deps, print, result, actorId, stop, refuse);

  print(options.apply ? MESSAGES.titleRun : MESSAGES.titleDry);
  const plan = await planBackfill(db, deps.scope);
  result.plan = plan;
  for (const line of formatPlanReport(plan)) print(line);
  if (!options.apply) {
    print(MESSAGES.dryEnd);
    return result;
  }
  if (plan.total === 0) {
    print(MESSAGES.nothingToLoad);
    return result;
  }
  if (options.confirmed === null)
    return { ...stop(MESSAGES.stopForConfirmation(plan.total)), plan };
  if (options.confirmed !== plan.total)
    return {
      ...refuse(MESSAGES.confirmationMismatch(options.confirmed, plan.total)),
      plan,
    };

  const run = await runBackfill(db, {
    actorId: actorId!,
    scope: deps.scope,
    now: deps.now,
  });
  print(MESSAGES.loaded(run));
  for (const failure of run.failures) print(MESSAGES.failure(failure));
  return { ...result, plan, run, exitCode: run.failures.length > 0 ? 1 : 0 };
}

async function undoMode(
  options: CliOptions,
  deps: CliDeps,
  print: (line: string) => void,
  result: CliResult,
  actorId: string | null,
  stop: (line: string) => CliResult,
  refuse: (why: string) => CliResult,
): Promise<CliResult> {
  const batchId = options.undoBatchId!;
  print(MESSAGES.titleUndo(batchId));
  let preview: BackfillUndoResult;
  try {
    preview = await undoBackfill(deps.db, {
      batchId,
      actorId: actorId ?? '',
      apply: false,
    });
  } catch (error) {
    if (error instanceof BackfillRefusal) return refuse(error.message);
    throw error;
  }
  print(MESSAGES.undoWould(preview.removable.length, preview.kept.length));
  for (const kept of preview.kept)
    print(MESSAGES.undoKept(kept.code, kept.why));
  if (!options.apply) {
    print(MESSAGES.dryEnd);
    return { ...result, undo: preview };
  }
  if (options.confirmed === null)
    return {
      ...stop(MESSAGES.stopForConfirmation(preview.removable.length)),
      undo: preview,
    };
  if (options.confirmed !== preview.removable.length)
    return {
      ...refuse(
        MESSAGES.confirmationMismatch(
          options.confirmed,
          preview.removable.length,
        ),
      ),
      undo: preview,
    };
  const undone = await undoBackfill(deps.db, {
    batchId,
    actorId: actorId!,
    apply: true,
  });
  print(MESSAGES.undone(undone));
  return { ...result, undo: undone };
}

async function main(): Promise<void> {
  const databaseUrl = process.env['DATABASE_URL'] ?? null;
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl ?? undefined }),
  });
  try {
    const result = await runNapSo(parseArgs(process.argv.slice(2)), {
      db,
      databaseUrl,
    });
    process.exitCode = result.exitCode;
  } finally {
    await db.$disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
