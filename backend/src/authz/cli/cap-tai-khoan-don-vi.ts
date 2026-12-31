/**
 * Issues the accounts of the 17 processing units and gives the units the permission template under which they only
 * report results on petitions given to them (SPEC L7, BR-18, BR-19, BR-20, BR-27).
 *
 * DRY RUN by default: it says, per unit, which accounts are kept, renamed or created, whose dispatcher flag goes off
 * and which template replaces which. It writes nothing.
 *
 * `--that` does it:
 *   1. writes the hand-over workbooks (one overview, one per unit) into a new folder under `--ra`, outside the repository;
 *   2. in ONE transaction: the permission template and the configuration of the 17 units (one change in the history of
 *      "Phân quyền"), the accounts, and the batch row that `--hoan-tac` reads. The template is a COPY of the one the units
 *      use at that moment with only its petition part replaced, so what an administrator changed by hand elsewhere stays.
 *      The overrides of a unit stay too.
 * If the transaction fails, nothing is stored and the folder is deleted.
 *
 * Passwords exist only in the workbooks: never on the screen, in the audit log or in the batch.
 * Run it BEFORE `nap-don-vi-xu-ly-don-thu`: linking petitions to units that may still edit everything they see would
 * open thousands of petitions to them. That tool refuses until this one has run.
 *
 * On the server (after `set -a && . ./.env && set +a`, from /home/pc02/current/backend):
 *   node dist/src/authz/cli/cap-tai-khoan-don-vi.js
 *   node dist/src/authz/cli/cap-tai-khoan-don-vi.js --that --nguoi-thuc-hien <admin> --ra <folder> --dia-chi <url>
 *   node dist/src/authz/cli/cap-tai-khoan-don-vi.js --hoan-tac <batchId> --nguoi-thuc-hien <admin>
 */
import { PrismaClient, type Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcrypt';
import { rmSync } from 'node:fs';
import { AuditService } from '../../audit/audit.service';
import { getBcryptCost } from '../../auth/utils/password-hash.util';
import { ROLE_NAMES } from '../../common/constants/role.constants';
import { AuthzService } from '../authz.service';
import { AuthzAdminService } from '../admin/authz-admin.service';
import {
  sameDoc,
  type TeamDoc,
  type TemplateDoc,
  type WantedItem,
} from '../admin/documents';
import {
  STARTER_TEMPLATES,
  processingUnitTemplate,
} from '../admin/starter-templates';
import type { Reach } from '../engine/types';
import { repoRootOf } from './ap-so-do-pc02';
import { memorablePasswords } from './memorable-password';
import {
  ACCOUNT_BATCH_KIND,
  LINK_BATCH_KIND,
  PROCESSING_TEMPLATE_CODE,
  PROCESSING_UNITS,
  fullName,
  passwordNote,
  planAccounts,
  type AccountPlan,
  type AccountSnapshot,
  type PlannedUnitAccount,
} from './unit-accounts';
import {
  claimFolder,
  handoverFiles,
  handoverProblem,
  writeHandover,
} from './unit-accounts-xlsx';

const TX_OPTIONS = { timeout: 120_000, maxWait: 10_000 } as const;
const REASON = 'Cấp tài khoản đơn vị xử lý đơn thư';
const pair = (p: { action: string; subject: string }) =>
  `${p.action}:${p.subject}`;

export interface AccountRunOptions {
  apply: boolean;
  outFolder: string | null;
  address: string | null;
  actorUsername: string | null;
  undoBatchId: string | null;
}
export interface AccountRunDeps {
  db: PrismaClient;
  print?: (line: string) => void;
  repoRoot?: string;
  passwords?: (count: number) => string[];
  now?: () => Date;
}
export interface AccountRunResult {
  refused: string | null;
  batchId: string | null;
  created: string[];
  changed: string[];
  files: string[];
}

/** What a batch did, for its undo. Usernames, names and flags: never a password. */
interface BatchItem {
  userId: string;
  username: string;
  created: boolean;
  reopened: boolean;
  passwordIssued: boolean;
  before: {
    firstName: string | null;
    lastName: string | null;
    canDispatch: boolean;
    isLeader: boolean | null;
  } | null;
  teamId: string | null;
}
interface BatchContent {
  changeSetId: string | null;
  templateEntries: Record<string, Reach>;
  accounts: BatchItem[];
}

type Db = PrismaClient | Prisma.TransactionClient;
const contentOf = (items: Prisma.JsonValue) => items as unknown as BatchContent;

async function loadAccounts(db: Db): Promise<AccountSnapshot> {
  const [users, batches] = await Promise.all([
    db.user.findMany({
      select: {
        id: true,
        username: true,
        firstName: true,
        lastName: true,
        isActive: true,
        canDispatch: true,
        lastLoginAt: true,
        workId: true,
        role: { select: { name: true } },
        userTeams: { select: { teamId: true, isLeader: true } },
      },
    }),
    db.unitToolBatch.findMany({
      where: { kind: ACCOUNT_BATCH_KIND },
      orderBy: { createdAt: 'asc' },
    }),
  ]);
  const issuedIn = new Map<string, string>();
  const lockedByUndo = new Set<string>();
  for (const batch of batches) {
    for (const item of contentOf(batch.items).accounts) {
      if (batch.revertedAt) {
        if (item.created) lockedByUndo.add(item.userId);
      } else {
        lockedByUndo.delete(item.userId);
        if (item.passwordIssued) issuedIn.set(item.userId, batch.id);
      }
    }
  }
  return {
    accounts: users.map((u) => ({
      id: u.id,
      username: u.username,
      firstName: u.firstName,
      lastName: u.lastName,
      roleName: u.role.name,
      isActive: u.isActive,
      canDispatch: u.canDispatch,
      everLoggedIn: u.lastLoginAt !== null,
      workId: u.workId,
      teams: u.userTeams,
    })),
    issuedIn,
    lockedByUndo,
  };
}

interface TemplatePlan {
  problem: string | null;
  entries: Record<string, Reach>;
  wanted: WantedItem[];
  expected: Record<string, number>;
  unitsToSwitch: string[];
}

/** The template of the units and what has to change so that all 17 carry it. */
async function planTemplate(
  db: PrismaClient,
  admin: AuthzAdminService,
): Promise<TemplatePlan> {
  const refuse = (problem: string): TemplatePlan => ({
    problem,
    entries: {},
    wanted: [],
    expected: {},
    unitsToSwitch: [],
  });
  const teamIds = PROCESSING_UNITS.map((u) => u.teamId);
  const [configs, own, lastBatch] = await Promise.all([
    db.teamPermissionConfig.findMany({
      where: { teamId: { in: teamIds } },
      include: {
        overrides: {
          include: { permission: { select: { action: true, subject: true } } },
        },
      },
    }),
    db.permissionTemplate.findUnique({
      where: { code: PROCESSING_TEMPLATE_CODE },
      select: { id: true },
    }),
    db.unitToolBatch.findFirst({
      where: { kind: ACCOUNT_BATCH_KIND },
      orderBy: { createdAt: 'desc' },
    }),
  ]);
  const missing = PROCESSING_UNITS.filter(
    (u) =>
      !configs.some(
        (c) =>
          c.teamId === u.teamId && c.mode === 'EXPLICIT' && c.memberTemplateId,
      ),
  );
  if (missing.length)
    return refuse(
      `chưa có cấu hình quyền riêng: ${missing.map((u) => u.label).join(', ')}.`,
    );

  const withLeaders = configs.filter((c) => c.leaderTemplateId !== null);
  if (withLeaders.length)
    return refuse(
      `có mẫu quyền riêng cho trưởng đơn vị: ${withLeaders.map((c) => PROCESSING_UNITS.find((u) => u.teamId === c.teamId)!.label).join(', ')}. Bỏ mẫu riêng trước, vì bốn tài khoản của đơn vị dùng chung một mẫu.`,
    );
  const toSwitch = configs.filter((c) => c.memberTemplateId !== own?.id);
  const sources = [
    ...new Set(
      configs
        .map((c) => c.memberTemplateId as string)
        .filter((id) => id !== own?.id),
    ),
  ];
  if (sources.length > 1)
    return refuse(
      `các đơn vị đang dùng ${sources.length} mẫu quyền khác nhau: cần thống nhất một mẫu trước.`,
    );

  const meta = STARTER_TEMPLATES.find(
    (t) => t.code === PROCESSING_TEMPLATE_CODE,
  )!;
  const entries = sources.length
    ? processingUnitTemplate((await admin.templateDoc(sources[0])).doc.entries)
    : processingUnitTemplate(
        // The last run may be older than a part of the template that was added since (the ward part, 31/12/2026).
        contentOf(lastBatch?.items ?? { templateEntries: {} }).templateEntries,
      );
  const doc: TemplateDoc = {
    code: meta.code,
    name: meta.name,
    description: meta.description,
    status: 'ACTIVE',
    entries,
  };
  if (own) {
    const stored = (await admin.templateDoc(own.id)).doc;
    // Somebody changed it by hand, or created it from the starter button: giving it to 17 units would give them
    // something nobody looked at here (AC-58).
    if (stored.status !== 'ACTIVE' || !sameDoc(stored.entries, entries))
      return refuse(
        `mẫu "${meta.name}" đã có nhưng nội dung khác bản sẽ gán: kiểm tra lại mẫu ở màn Phân quyền.`,
      );
  }
  const templateId = own?.id ?? admin.newTemplateId();
  const wanted: WantedItem[] = own
    ? []
    : [{ type: 'template', id: templateId, after: doc }];
  for (const c of toSwitch) {
    const after: TeamDoc = {
      mode: 'EXPLICIT',
      memberTemplateId: templateId,
      leaderTemplateId: null,
      overrides: c.overrides.map((o) => ({
        permission: pair(o.permission),
        effect: o.effect,
        reach: o.reach as Reach | null,
        reason: o.reason,
        expiresAt: o.expiresAt?.toISOString() ?? null,
        audience: o.audience,
      })),
    };
    wanted.push({ type: 'team', id: c.teamId, after });
  }
  return {
    problem: null,
    entries,
    wanted,
    expected: Object.fromEntries(
      toSwitch.map((c) => [`team:${c.teamId}`, c.revision]),
    ),
    unitsToSwitch: toSwitch.map(
      (c) => PROCESSING_UNITS.find((u) => u.teamId === c.teamId)!.label,
    ),
  };
}

function printPlan(
  print: (l: string) => void,
  plan: AccountPlan,
  template: TemplatePlan,
): void {
  const created = plan.accounts.filter((a) => !a.existing);
  print(
    `Tài khoản: dùng lại ${plan.accounts.length - created.length}, tạo mới ${created.length}, tổng ${plan.accounts.length}.`,
  );
  for (const unit of PROCESSING_UNITS) {
    print(`── ${unit.label}`);
    for (const a of plan.accounts.filter((x) => x.unit === unit)) {
      const renamed =
        a.existing && fullName(a.existing) !== fullName(a)
          ? `, đổi tên từ "${fullName(a.existing)}"`
          : '';
      print(
        `   ${a.username.padEnd(14)} ${fullName(a)} [${a.existing ? 'đã có' : 'TẠO MỚI'}${renamed}] ${passwordNote(a.password)}`,
      );
    }
  }
  print(
    `Tắt cờ điều phối: ${plan.dispatchOff.map((a) => a.username).join(', ') || 'không có'}.`,
  );
  print(
    `Đổi sang mẫu "chỉ nhập kết quả": ${template.unitsToSwitch.join(', ') || 'không, các đơn vị đã mang mẫu này'}.`,
  );
}

export async function runUnitAccounts(
  options: AccountRunOptions,
  deps: AccountRunDeps,
): Promise<AccountRunResult> {
  const { db } = deps;
  const print = deps.print ?? ((l: string) => console.log(l));
  const result: AccountRunResult = {
    refused: null,
    batchId: null,
    created: [],
    changed: [],
    files: [],
  };
  const refuse = (why: string): AccountRunResult => {
    print(`DỪNG: ${why}`);
    return { ...result, refused: why };
  };
  const audit = new AuditService(db as never);
  const authz = new AuthzService(db as never);
  const admin = new AuthzAdminService(db as never, authz, audit);
  /**
   * The permission service writing inside OUR transaction: its own `$transaction` runs in the one that is open, so the
   * permissions, the accounts and the batch are stored together or not at all.
   */
  const adminIn = (tx: Prisma.TransactionClient) =>
    new AuthzAdminService(
      new Proxy(tx, {
        get: (target, property, receiver) =>
          property === '$transaction'
            ? (work: (inner: Prisma.TransactionClient) => unknown) => work(tx)
            : (Reflect.get(target, property, receiver) as unknown),
      }) as never,
      authz,
      audit,
    );

  const actor = options.actorUsername
    ? await db.user.findUnique({
        where: { username: options.actorUsername },
        select: { id: true, isActive: true, role: { select: { name: true } } },
      })
    : null;
  if (
    (options.apply || options.undoBatchId) &&
    (!actor?.isActive || actor.role.name !== ROLE_NAMES.ADMIN)
  )
    return refuse(
      'cần --nguoi-thuc-hien <tên đăng nhập của một quản trị viên đang hoạt động>.',
    );
  if (options.undoBatchId) return undo(options.undoBatchId, actor!.id);

  const plan = planAccounts(await loadAccounts(db));
  const template = await planTemplate(db, admin);
  if (plan.blockers.length) return refuse(plan.blockers.join(' '));
  if (template.problem) return refuse(template.problem);
  printPlan(print, plan, template);
  if (!options.apply) {
    print('CHẠY THỬ: chưa ghi gì. Thêm --that để ghi thật.');
    return result;
  }

  const needsWork =
    template.wanted.length > 0 ||
    plan.dispatchOff.length > 0 ||
    plan.accounts.some((a) => a.password.kind === 'NEW' || differs(a));
  if (!needsWork) {
    print('Mọi thứ đã đúng: không có gì để ghi.');
    return result;
  }
  const officer = await db.role.findUnique({
    where: { name: ROLE_NAMES.OFFICER },
    select: { id: true },
  });
  if (!officer) return refuse('không thấy vai trò cán bộ.');
  if (!options.outFolder || !options.address)
    return refuse(
      'cần --ra <thư mục ngoài kho mã> và --dia-chi <địa chỉ truy cập>.',
    );
  const stamp = (deps.now ?? (() => new Date()))()
    .toISOString()
    .slice(0, 19)
    .replace(/[-:]/g, '')
    .replace('T', '-');
  const { folder, files } = handoverFiles(options.outFolder, stamp);
  const problem = handoverProblem(folder, deps.repoRoot ?? repoRootOf());
  if (problem) return refuse(problem);

  const issued = plan.accounts.filter((a) => a.password.kind === 'NEW');
  const passwords = (deps.passwords ?? memorablePasswords)(issued.length);
  const hashes = await Promise.all(
    passwords.map((p) => bcrypt.hash(p, getBcryptCost())),
  );
  const secret = new Map(
    issued.map((a, i) => [
      a.username,
      { password: passwords[i], hash: hashes[i] },
    ]),
  );

  claimFolder(folder);
  try {
    await writeHandover(
      files,
      plan.accounts.map((a) => ({
        unit: a.unit.label,
        name: fullName(a),
        username: a.username,
        password: secret.get(a.username)?.password ?? '',
        address: options.address!,
        note: passwordNote(a.password),
      })),
    );
    result.batchId = await db.$transaction(async (tx) => {
      const changeSetId = template.wanted.length
        ? (
            await adminIn(tx).commit(
              actor!.id,
              'TEAM_CONFIG_APPLIED',
              template.wanted,
              { reason: REASON, expected: template.expected },
            )
          ).changeSetId
        : null;
      return writeAccounts(tx, officer.id, changeSetId);
    }, TX_OPTIONS);
  } catch (err) {
    rmSync(folder, { recursive: true, force: true });
    throw err;
  }
  result.files = files.map((f) => f.path);
  print(
    `ĐÃ GHI: tạo ${result.created.length}, cập nhật ${result.changed.length} tài khoản. Mã lô (để hoàn tác): ${result.batchId}`,
  );
  print(
    `Mật khẩu chỉ có trong ${files.length} tệp ở ${folder} (không in ra màn hình).`,
  );
  return result;

  async function writeAccounts(
    tx: Prisma.TransactionClient,
    officerRoleId: string,
    changeSetId: string | null,
  ): Promise<string> {
    const items: BatchItem[] = [];
    for (const a of plan.accounts)
      items.push(...(await writeAccount(tx, a, officerRoleId)));
    // A locked standard account is not touched above, but its flag goes off too: opened later, it must not read all.
    const standard = new Set(
      plan.accounts
        .filter((a) => a.password.kind !== 'LOCKED')
        .map((a) => a.existing?.id),
    );
    for (const other of plan.dispatchOff.filter((d) => !standard.has(d.id))) {
      await tx.user.update({
        where: { id: other.id },
        data: { canDispatch: false },
      });
      result.changed.push(other.username);
      items.push({
        userId: other.id,
        username: other.username,
        created: false,
        reopened: false,
        passwordIssued: false,
        before: {
          firstName: other.firstName,
          lastName: other.lastName,
          canDispatch: true,
          isLeader: null,
        },
        teamId: null,
      });
    }
    const content: BatchContent = {
      changeSetId,
      templateEntries: template.entries,
      accounts: items,
    };
    const batch = await tx.unitToolBatch.create({
      data: {
        kind: ACCOUNT_BATCH_KIND,
        actorId: actor!.id,
        items: content as unknown as Prisma.InputJsonValue,
      },
    });
    await audit.log(
      {
        userId: actor!.id,
        action: 'UNIT_ACCOUNTS_ISSUED',
        subject: 'User',
        subjectId: batch.id,
        metadata: {
          created: result.created,
          changed: result.changed,
          changeSetId,
        },
      },
      tx,
    );
    return batch.id;
  }

  async function writeAccount(
    tx: Prisma.TransactionClient,
    a: PlannedUnitAccount,
    officerRoleId: string,
  ): Promise<BatchItem[]> {
    const hash = secret.get(a.username)?.hash;
    const base = {
      username: a.username,
      teamId: a.unit.teamId,
      passwordIssued: !!hash,
    };
    if (!a.existing) {
      const user = await tx.user.create({
        data: {
          username: a.username,
          firstName: a.firstName,
          lastName: a.lastName,
          workId: a.workId,
          passwordHash: hash!,
          roleId: officerRoleId,
          mustChangePassword: true,
          // Every officer account in use has this off; an account made with it on cannot sign in.
          twoFaSetupRequired: false,
          userTeams: {
            create: { teamId: a.unit.teamId, isLeader: a.isLeader },
          },
        },
        select: { id: true },
      });
      result.created.push(a.username);
      return [
        {
          ...base,
          userId: user.id,
          created: true,
          reopened: false,
          before: null,
        },
      ];
    }
    if (!hash && !differs(a)) return [];
    const membership = {
      userId_teamId: { userId: a.existing.id, teamId: a.unit.teamId },
    };
    await tx.user.update({
      where: { id: a.existing.id },
      data: {
        firstName: a.firstName,
        lastName: a.lastName,
        canDispatch: false,
        ...(a.reopen && { isActive: true }),
        // A session opened with an earlier password ends with it.
        ...(hash && {
          passwordHash: hash,
          mustChangePassword: true,
          refreshTokenHash: null,
          tokenVersion: { increment: 1 },
        }),
      },
    });
    await tx.userTeam.update({
      where: membership,
      data: { isLeader: a.isLeader },
    });
    result.changed.push(a.username);
    return [
      {
        ...base,
        userId: a.existing.id,
        // Reopened after an undo: still an account this tool made, so another undo locks it again.
        created: a.reopen,
        reopened: a.reopen,
        before: {
          firstName: a.existing.firstName,
          lastName: a.existing.lastName,
          canDispatch: a.existing.canDispatch,
          isLeader: leaderBefore(a),
        },
      },
    ];
  }

  /**
   * The undo of a change set refuses when its template has changed since. The one change that is ours, the part of the
   * template added after that run, is taken back first; with any other change the undo still refuses.
   */
  async function dropAddedPart(
    tx: Prisma.TransactionClient,
    changeSetId: string,
    actorId: string,
  ): Promise<void> {
    const set = await tx.permissionChangeSet.findUnique({
      where: { id: changeSetId },
    });
    for (const item of (set?.changes ?? []) as unknown as WantedItem[]) {
      if (item.type !== 'template' || !item.after) continue;
      const row = await tx.permissionTemplate.findUnique({
        where: { id: item.id },
        select: { id: true },
      });
      if (!row) continue;
      const stored = (await adminIn(tx).templateDoc(item.id)).doc;
      const withPart = {
        ...item.after,
        entries: processingUnitTemplate(item.after.entries),
      };
      if (sameDoc(stored, item.after) || !sameDoc(stored, withPart)) continue;
      await adminIn(tx).commit(
        actorId,
        'TEMPLATE_UPDATED',
        [{ type: 'template', id: item.id, after: item.after }],
        { reason: REASON },
      );
    }
  }

  async function undo(
    batchId: string,
    actorId: string,
  ): Promise<AccountRunResult> {
    const batch = await db.unitToolBatch.findFirst({
      where: { id: batchId, kind: ACCOUNT_BATCH_KIND },
    });
    if (!batch) return refuse(`không thấy lô tài khoản ${batchId}.`);
    if (batch.revertedAt) return refuse(`lô ${batchId} đã hoàn tác rồi.`);
    // The other way round the units could again change petitions that were only linked to them (BR-27).
    const linked = await db.unitToolBatch.findFirst({
      where: { kind: LINK_BATCH_KIND, revertedAt: null },
      select: { id: true },
    });
    if (linked)
      return refuse(
        `lô nạp đơn vị xử lý ${linked.id} còn hiệu lực: hoàn tác lô đó trước.`,
      );
    const content = contentOf(batch.items);
    await db.$transaction(async (tx) => {
      if (content.changeSetId) await dropAddedPart(tx, content.changeSetId, actorId);
      if (content.changeSetId)
        await adminIn(tx).undo(content.changeSetId, actorId, {
          reason: `${REASON}: hoàn tác lô ${batchId}`,
        });
      for (const item of content.accounts) {
        if (item.created) {
          await tx.user.update({
            where: { id: item.userId },
            data: {
              isActive: false,
              refreshTokenHash: null,
              tokenVersion: { increment: 1 },
            },
          });
          continue;
        }
        const { isLeader, ...user } = item.before!;
        await tx.user.update({ where: { id: item.userId }, data: user });
        if (item.teamId && isLeader !== null)
          await tx.userTeam.update({
            where: {
              userId_teamId: { userId: item.userId, teamId: item.teamId },
            },
            data: { isLeader },
          });
      }
      await tx.unitToolBatch.update({
        where: { id: batchId },
        data: { revertedAt: new Date() },
      });
      await audit.log(
        {
          userId: actorId,
          action: 'UNIT_ACCOUNTS_UNDONE',
          subject: 'User',
          subjectId: batchId,
          metadata: { accounts: content.accounts.length },
        },
        tx,
      );
    }, TX_OPTIONS);
    print(
      `ĐÃ HOÀN TÁC lô ${batchId}: khoá tài khoản đã tạo, trả lại tên, cờ và mẫu quyền.`,
    );
    print(
      'LƯU Ý: mật khẩu cũ của các tài khoản dùng lại không khôi phục được; đặt lại mật khẩu ở Quản lý người dùng nếu cần.',
    );
    return { ...result, batchId };
  }
}

const leaderBefore = (a: PlannedUnitAccount): boolean =>
  a.existing!.teams.find((t) => t.teamId === a.unit.teamId)!.isLeader;

/** Something but the password differs from what the account should be. A locked account is listed, not touched. */
const differs = (a: PlannedUnitAccount): boolean =>
  !!a.existing &&
  a.password.kind !== 'LOCKED' &&
  (a.existing.firstName !== a.firstName ||
    a.existing.lastName !== a.lastName ||
    a.existing.canDispatch ||
    leaderBefore(a) !== a.isLeader);

function argOf(argv: readonly string[], name: string): string | null {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--')
    ? argv[i + 1]
    : null;
}

export function parseArgs(argv: readonly string[]): AccountRunOptions {
  return {
    apply: argv.includes('--that'),
    outFolder: argOf(argv, '--ra'),
    address: argOf(argv, '--dia-chi'),
    actorUsername: argOf(argv, '--nguoi-thuc-hien'),
    undoBatchId: argOf(argv, '--hoan-tac'),
  };
}

async function main(): Promise<void> {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env['DATABASE_URL'] }),
  });
  try {
    if (
      (await runUnitAccounts(parseArgs(process.argv.slice(2)), { db })).refused
    )
      process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
