/**
 * Links existing petitions to the unit their "Đơn vị xử lý" names (SPEC L6, BR-24, BR-27). New and changed petitions are
 * linked by the application; this is for the ones written before it did, and after a run of the old-system update.
 *
 * DRY RUN by default: petitions per unit, a sample, the names that mention a unit but were NOT recognised, and how many
 * petitions each unit sees before and after. It writes nothing.
 *
 * `--that --xac-nhan <N>` writes, N being the number the dry run printed: another number means the data moved since, and
 * the run is refused. Refused as well while one of the 17 units does not yet carry the "only report results" template, or
 * while what it really gives (the content of the template, a leader's own template, the exceptions of the unit or of one
 * of its people) lets anybody do more with a petition: those units would get petitions they may edit and delete.
 * The petitions are written in groups of 1,000, each its own transaction (about 3.5 ms a row: nobody waits long) that
 * also puts the petitions it REALLY changed on the batch: one a person linked meanwhile is theirs, and an undo leaves it
 * alone. A run that dies half-way is continued by running again and undone like any other.
 * `updatedAt` stays: an open form is not told that somebody else changed the petition.
 *
 * `--hoan-tac <batchId>` puts back what was there, except where the link was changed since; those are listed.
 *
 * On the server (after `set -a && . ./.env && set +a`, from /home/pc02/current/backend):
 *   node dist/src/petitions/cli/nap-don-vi-xu-ly-don-thu.js
 *   node dist/src/petitions/cli/nap-don-vi-xu-ly-don-thu.js --that --xac-nhan <N> --nguoi-thuc-hien <admin>
 *   node dist/src/petitions/cli/nap-don-vi-xu-ly-don-thu.js --hoan-tac <batchId> --nguoi-thuc-hien <admin>
 */
import { PrismaClient, type Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  reachIncludes,
  resourceOfPermission,
} from '../../../prisma/permission-resources';
import { AuditService } from '../../audit/audit.service';
import { processingUnitTemplate } from '../../authz/admin/starter-templates';
import { AuthzService } from '../../authz/authz.service';
import {
  LINK_BATCH_KIND,
  PROCESSING_TEMPLATE_CODE,
  PROCESSING_UNITS,
} from '../../authz/cli/unit-accounts';
import { compile } from '../../authz/engine/compile';
import type { EffectivePermissions } from '../../authz/engine/types';
import { ROLE_NAMES } from '../../common/constants/role.constants';
import { boDauTiengViet } from '../../common/utils/chuan-hoa-ten.util';
import {
  PROCESSING_UNIT_WHERE,
  resolveProcessingTeam,
  type ProcessingUnit,
} from '../processing-unit';

const GROUP_SIZE = 1_000;
const SAMPLE_SIZE = 20;
const TX_OPTIONS = { timeout: 60_000, maxWait: 10_000 } as const;
/** A name that says "đội", "tổ" or "cơ sở" and was not recognised is worth a look; "Trả đơn" is not. */
const MENTIONS_A_UNIT = /\b(?:doi|to|co so)\b/;

export interface LinkOptions {
  apply: boolean;
  confirmed: number | null;
  actorUsername: string | null;
  undoBatchId: string | null;
}
export interface LinkDeps {
  db: PrismaClient;
  print?: (line: string) => void;
}
export interface LinkResult {
  refused: string | null;
  batchId: string | null;
  /** Petitions to link (dry run) or linked / put back (real run). */
  changed: number;
  /** Undo only: petitions left alone because their unit changed after the batch. */
  skipped: string[];
}

interface Row {
  id: string;
  stt: string;
  name: string;
  before: string | null;
}
interface BatchGroup {
  unitId: string;
  before: string | null;
  petitionIds: string[];
}
const groupsOf = (items: Prisma.JsonValue) =>
  (items as unknown as { groups: BatchGroup[] }).groups;

function argOf(argv: readonly string[], name: string): string | null {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--')
    ? argv[i + 1]
    : null;
}

/** What a processing unit may do with petitions (SPEC BR-06, BR-07): each permission and how far it may reach. */
const ALLOWED = processingUnitTemplate({});

/** The petition permissions a person has through this unit or in their own name that go further than allowed. */
function beyondAllowed(rights: EffectivePermissions, unitId: string): string[] {
  return [...rights.grants]
    .filter(
      ([permission, grants]) =>
        resourceOfPermission(permission)?.key === 'petitions' &&
        grants.some(
          (g) =>
            (g.teamId === unitId || g.teamId === null) &&
            g.source.kind !== 'DATA_GRANT' &&
            !(
              ALLOWED[permission] &&
              reachIncludes(ALLOWED[permission], g.reach)
            ),
        ),
    )
    .map(([permission]) => permission)
    .sort();
}

/**
 * Why a unit cannot be given petitions yet, one line per unit and cause; empty when all 17 may only report results. The
 * answer is the permission engine's own, for a plain member, for a leader, and for each person of the unit; people are
 * counted, never named.
 */
async function unitsAllowedTooMuch(db: PrismaClient): Promise<string[]> {
  const now = new Date();
  const { org, config, users } = await new AuthzService(db as never).snapshot();
  return PROCESSING_UNITS.flatMap(({ teamId, label }) => {
    const as = (isLeader: boolean) =>
      beyondAllowed(
        compile(
          org,
          config,
          {
            id: '',
            roleName: '',
            rolePermissions: [],
            canDispatch: false,
            memberships: [{ teamId, isLeader }],
            overrides: [],
            dataGrants: [],
          },
          now,
        ),
        teamId,
      );
    const member = as(false);
    const leader = as(true).filter((p) => !member.includes(p));
    const personal = new Set<string>();
    let people = 0;
    for (const userId of org.members.get(teamId) ?? []) {
      const user = users.get(userId);
      if (!user || user.roleName === ROLE_NAMES.ADMIN) continue;
      const own = beyondAllowed(compile(org, config, user, now), teamId).filter(
        (p) => !member.includes(p) && !leader.includes(p),
      );
      if (own.length) people += 1;
      own.forEach((p) => personal.add(p));
    }
    const line = (who: string, permissions: readonly string[]) =>
      permissions.length
        ? [`${label}: ${who} được quá mức ở ${permissions.join(', ')}`]
        : [];
    return [
      ...line('thành viên', member),
      ...line('trưởng đơn vị', leader),
      ...line(`quyền riêng của ${people} người`, [...personal].sort()),
    ];
  });
}

/** Petitions each unit sees now and once linked: the three columns of SPEC BR-03, counted in SQL. */
async function countSeen(
  db: PrismaClient,
  wanted: ReadonlyMap<string, readonly Row[]>,
): Promise<Map<string, { before: number; after: number }>> {
  const seen = new Map<string, { before: number; after: number }>();
  for (const [unitId, rows] of wanted) {
    const [{ before, gained }] = await db.$queryRaw<
      { before: number; gained: number }[]
    >`
      SELECT count(*) FILTER (WHERE sees)::int AS before, count(*) FILTER (WHERE NOT sees AND id = ANY(${rows.map((r) => r.id)}))::int AS gained
      FROM (SELECT id, coalesce("assignedTeamId" = ${unitId}, false) OR coalesce("processingTeamId" = ${unitId}, false) OR coalesce("createdTeamId" = ${unitId}, false) AS sees
            FROM petitions WHERE "deletedAt" IS NULL) p`;
    seen.set(unitId, { before, after: before + gained });
  }
  return seen;
}

/** Who sees more once the petitions are linked: the active people of each unit, and the dispatchers (AC-36). */
async function countPeople(
  db: PrismaClient,
  unitIds: string[],
): Promise<{ inUnit: Map<string, number>; dispatchers: number }> {
  const counted = { isActive: true, role: { name: { not: ROLE_NAMES.ADMIN } } };
  const [members, dispatchers] = await Promise.all([
    db.userTeam.groupBy({
      by: ['teamId'],
      where: { teamId: { in: unitIds }, user: counted },
      _count: { userId: true },
    }),
    db.user.count({ where: { ...counted, canDispatch: true } }),
  ]);
  return {
    inUnit: new Map(members.map((m) => [m.teamId, m._count.userId])),
    dispatchers,
  };
}

export async function linkProcessingUnits(
  options: LinkOptions,
  deps: LinkDeps,
): Promise<LinkResult> {
  const { db } = deps;
  const print = deps.print ?? ((l: string) => console.log(l));
  const refuse = (why: string): LinkResult => {
    print(`DỪNG: ${why}`);
    return { refused: why, batchId: null, changed: 0, skipped: [] };
  };
  const audit = new AuditService(db as never);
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

  const units: ProcessingUnit[] = await db.team.findMany({
    where: PROCESSING_UNIT_WHERE,
    select: { id: true, name: true },
  });
  const petitions = await db.petition.findMany({
    where: { donViGiaiQuyet: { not: null } },
    select: {
      id: true,
      stt: true,
      donViGiaiQuyet: true,
      processingTeamId: true,
    },
    orderBy: { id: 'asc' },
  });
  const unitOfName = new Map<string, string | null>();
  const wanted = new Map<string, Row[]>();
  const unknown = new Map<string, number>();
  let already = 0;
  for (const p of petitions) {
    const name = p.donViGiaiQuyet as string;
    if (!unitOfName.has(name))
      unitOfName.set(name, resolveProcessingTeam(name, units));
    const unitId = unitOfName.get(name) as string | null;
    if (!unitId) {
      if (MENTIONS_A_UNIT.test(boDauTiengViet(name)))
        unknown.set(name, (unknown.get(name) ?? 0) + 1);
    } else if (p.processingTeamId === unitId) already += 1;
    else {
      const rows = wanted.get(unitId) ?? [];
      rows.push({ id: p.id, stt: p.stt, name, before: p.processingTeamId });
      wanted.set(unitId, rows);
    }
  }
  const total = [...wanted.values()].reduce(
    (sum, rows) => sum + rows.length,
    0,
  );
  await report();
  const tooMuch = await unitsAllowedTooMuch(db);
  if (!options.apply) {
    tooMuch.forEach((line) => print(`LƯU Ý, chạy thật sẽ bị từ chối: ${line}`));
    print(
      `CHẠY THỬ: chưa ghi gì. Ghi thật: --that --xac-nhan ${total} --nguoi-thuc-hien <admin>.`,
    );
    return { refused: null, batchId: null, changed: total, skipped: [] };
  }

  const ready = await db.teamPermissionConfig.count({
    where: {
      teamId: { in: PROCESSING_UNITS.map((u) => u.teamId) },
      mode: 'EXPLICIT',
      memberTemplate: { code: PROCESSING_TEMPLATE_CODE },
    },
  });
  if (ready < PROCESSING_UNITS.length)
    return refuse(
      `mới có ${ready}/${PROCESSING_UNITS.length} đơn vị mang mẫu "chỉ nhập kết quả": chạy cap-tai-khoan-don-vi trước.`,
    );
  if (tooMuch.length)
    return refuse(
      `có đơn vị được làm nhiều hơn "chỉ nhập kết quả" với Đơn thư. ${tooMuch.join('; ')}. Sửa ở màn Phân quyền theo tổ rồi chạy lại.`,
    );
  if (options.confirmed !== total)
    return refuse(
      `số xác nhận ${options.confirmed ?? '(không có)'} khác số sẽ ghi ${total}: đọc lại bản chạy thử.`,
    );
  if (total === 0) {
    print('Không có đơn nào cần nối.');
    return { refused: null, batchId: null, changed: 0, skipped: [] };
  }

  const batch = await db.$transaction(async (tx) => {
    const row = await tx.unitToolBatch.create({
      data: {
        kind: LINK_BATCH_KIND,
        actorId: actor!.id,
        items: { groups: [] },
      },
      select: { id: true },
    });
    await audit.log(
      {
        userId: actor!.id,
        action: 'PETITION_UNITS_LINKED',
        subject: 'Petition',
        subjectId: row.id,
        metadata: { petitions: total, units: wanted.size },
      },
      tx,
    );
    return row;
  });
  let changed = 0;
  for (const [unitId, rows] of wanted)
    for (const before of new Set(rows.map((r) => r.before))) {
      const ids = rows.filter((r) => r.before === before).map((r) => r.id);
      for (let i = 0; i < ids.length; i += GROUP_SIZE)
        changed += await linkGroup(
          batch.id,
          ids.slice(i, i + GROUP_SIZE),
          before,
          unitId,
        );
    }
  print(`ĐÃ NỐI ${changed} đơn. Mã lô (để hoàn tác): ${batch.id}`);
  if (changed !== total)
    print(
      `LƯU Ý: ${total - changed} đơn vừa được người dùng đổi đơn vị trong lúc chạy, giữ theo người dùng.`,
    );
  return { refused: null, batchId: batch.id, changed, skipped: [] };

  /** Links one group and puts what it changed on the batch, together or not at all. */
  function linkGroup(
    batchId: string,
    ids: string[],
    before: string | null,
    unitId: string,
  ): Promise<number> {
    return db.$transaction(async (tx) => {
      const linked = await tx.$queryRaw<{ id: string }[]>`
        UPDATE petitions SET "processingTeamId" = ${unitId}
        WHERE id = ANY(${ids}) AND "processingTeamId" IS NOT DISTINCT FROM ${before}
        RETURNING id`;
      const group: BatchGroup = {
        unitId,
        before,
        petitionIds: linked.map((r) => r.id),
      };
      await tx.$executeRaw`
        UPDATE unit_tool_batches SET items = jsonb_set(items, '{groups}', items->'groups' || ${JSON.stringify([group])}::jsonb)
        WHERE id = ${batchId}`;
      return linked.length;
    }, TX_OPTIONS);
  }

  /** Moves the link from one value to another, only where it still has the first; keeps `updatedAt`. */
  async function move(
    ids: readonly string[],
    from: string | null,
    to: string | null,
  ): Promise<number> {
    let count = 0;
    for (let i = 0; i < ids.length; i += GROUP_SIZE)
      count += await db.$executeRaw`
        UPDATE petitions SET "processingTeamId" = ${to}
        WHERE id = ANY(${ids.slice(i, i + GROUP_SIZE)}) AND "processingTeamId" IS NOT DISTINCT FROM ${from}`;
    return count;
  }

  async function undo(batchId: string, actorId: string): Promise<LinkResult> {
    const batch = await db.unitToolBatch.findFirst({
      where: { id: batchId, kind: LINK_BATCH_KIND },
    });
    if (!batch) return refuse(`không thấy lô nạp đơn vị ${batchId}.`);
    if (batch.revertedAt) return refuse(`lô ${batchId} đã hoàn tác rồi.`);
    let changed = 0;
    const skipped: string[] = [];
    for (const g of groupsOf(batch.items)) {
      const moved = await db.petition.findMany({
        where: {
          id: { in: g.petitionIds },
          OR: [
            { processingTeamId: null },
            { processingTeamId: { not: g.unitId } },
          ],
        },
        select: { stt: true, processingTeamId: true },
      });
      skipped.push(
        ...moved
          .filter((p) => p.processingTeamId !== g.before)
          .map((p) => p.stt),
      );
      changed += await move(g.petitionIds, g.unitId, g.before);
    }
    await db.$transaction(async (tx) => {
      await tx.unitToolBatch.update({
        where: { id: batchId },
        data: { revertedAt: new Date() },
      });
      await audit.log(
        {
          userId: actorId,
          action: 'PETITION_UNITS_UNLINKED',
          subject: 'Petition',
          subjectId: batchId,
          metadata: { petitions: changed, skipped: skipped.length },
        },
        tx,
      );
    });
    print(
      `ĐÃ HOÀN TÁC lô ${batchId}: ${changed} đơn. Giữ nguyên ${skipped.length} đơn đã đổi đơn vị sau lô này${skipped.length ? `: ${skipped.join(', ')}` : ''}.`,
    );
    return { refused: null, batchId, changed, skipped };
  }

  async function report(): Promise<void> {
    const nameOf = new Map(units.map((u) => [u.id, u.name]));
    const seen = await countSeen(db, wanted);
    const people = await countPeople(db, [...wanted.keys()]);
    print(
      `Đơn có ghi đơn vị: ${petitions.length}. Đã nối từ trước: ${already}. SẼ NỐI: ${total}.`,
    );
    for (const [unitId, rows] of [...wanted].sort(
      (a, b) => b[1].length - a[1].length,
    )) {
      const s = seen.get(unitId)!;
      print(
        `   ${(nameOf.get(unitId) as string).padEnd(24)} nối ${String(rows.length).padStart(6)}   đơn vị thấy: ${s.before} → ${s.after}   người: ${people.inUnit.get(unitId) ?? 0}`,
      );
    }
    const [{ held }] = await db.$queryRaw<{ held: number }[]>`
      SELECT count(*)::int AS held FROM petitions
      WHERE "deletedAt" IS NULL AND "assignedTeamId" IS NULL AND "processingTeamId" IS NULL
        AND id = ANY(${[...wanted.values()].flat().map((r) => r.id)})`;
    print(
      `   Người điều phối (không phải quản trị viên): ${people.dispatchers} người, thấy thêm ${held} đơn. Không ai mất đơn nào ở bước này.`,
    );
    const step = Math.max(1, Math.floor(total / SAMPLE_SIZE));
    print(`── Mẫu ${SAMPLE_SIZE} đơn`);
    [...wanted.entries()]
      .flatMap(([unitId, rows]) => rows.map((r) => ({ ...r, unitId })))
      .filter((_, i) => i % step === 0)
      .slice(0, SAMPLE_SIZE)
      .forEach((r) =>
        print(`   ${r.stt}: "${r.name}" → ${nameOf.get(r.unitId)}`),
      );
    const names = [...unknown].sort((a, b) => b[1] - a[1]);
    print(
      `── Tên nhắc tới đội/tổ/cơ sở nhưng KHÔNG xác định được: ${names.length} cách viết, ${names.reduce((n, [, c]) => n + c, 0)} đơn`,
    );
    for (const [name, count] of names)
      print(
        `   ${String(count).padStart(5)}  ${name.replace(/\s+/g, ' ').slice(0, 120)}`,
      );
    const [{ without }] = await db.$queryRaw<{ without: number }[]>`
      SELECT count(*)::int AS without FROM petitions
      WHERE "deletedAt" IS NULL AND "assignedTeamId" IS NULL AND "processingTeamId" IS NULL
        AND NOT (id = ANY(${[...wanted.values()].flat().map((r) => r.id)}))`;
    print(
      `Sau khi nối, còn ${without} đơn không có đơn vị nào: chỉ quản trị viên, người nhập và đơn vị tạo thấy.`,
    );
  }
}

export function parseArgs(argv: readonly string[]): LinkOptions {
  const confirmed = argOf(argv, '--xac-nhan');
  return {
    apply: argv.includes('--that'),
    confirmed:
      confirmed !== null && /^\d+$/.test(confirmed) ? Number(confirmed) : null,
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
      (await linkProcessingUnits(parseArgs(process.argv.slice(2)), { db }))
        .refused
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
