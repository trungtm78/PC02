/**
 * Seed DocumentNumber templates for all document types.
 *
 * Idempotent: skips template creation if an active template for the documentType
 * already exists. Counter currentValue is only initialised (never decreased) —
 * existing counters managed by the engine are never touched.
 *
 * Run: npx ts-node prisma/seed-document-numbers.ts
 * Or imported by deploy pipeline as seedDocumentNumbers(prisma).
 */

import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  counterPeriodKey,
  UNIT_NUMBERING_YEAR_STARTS_ON,
  type ResetPeriod,
  type YearStart,
} from '../src/document-numbers/period-key.util';
import { readNumberingYearStart } from '../src/document-numbers/numbering-year-setting';

/**
 * 15/12, the day the hotfix of 16/12/2026 wrote into each template (`counterConfig.yearStartsOn`). Since the setting
 * `NAM_DANH_SO_BAT_DAU` the running code reads only the setting; the key stays on the templates for one deploy so that
 * the code still running between the migration and the restart keeps numbering in 2027, and this seed keeps it as
 * stored (it rewrites the counterConfig of 7 series on every deploy). A template this seed creates gets no key.
 */
export const NUMBERING_YEAR_STARTS_ON: YearStart = UNIT_NUMBERING_YEAR_STARTS_ON;

interface TemplateSpec {
  name: string;
  documentType: string;
  prefix: string;
  separator: string;
  inputMode: string;
  resetPeriod: string;
  padding: number;
  yearPattern: string; // e.g. "YYYY"
}

const TEMPLATES: TemplateSpec[] = [
  {
    // Mã hồ sơ theo hệ cũ: `năm-stt` (vd 2026-9705). Không tiền tố, không đệm số 0.
    name: 'Mã vụ việc',
    documentType: 'INCIDENT',
    prefix: '',
    separator: '-',
    inputMode: 'AUTO',
    resetPeriod: 'YEARLY',
    padding: 1,
    yearPattern: 'YYYY',
  },
  {
    // Mã hồ sơ theo hệ cũ: `năm-stt` (vd 2026-11142). Không tiền tố, không đệm số 0.
    name: 'Số tiếp nhận đơn thư',
    documentType: 'PETITION',
    prefix: '',
    separator: '-',
    inputMode: 'AUTO',
    resetPeriod: 'YEARLY',
    padding: 1,
    yearPattern: 'YYYY',
  },
  {
    // Mã hồ sơ phân công phường/xã: `năm-số` (vd 2026-186), như đơn thư và vụ việc. Cấp ở lần trình đầu tiên.
    name: 'Mã hồ sơ phân công phường/xã',
    documentType: 'WARD_ASSIGNMENT',
    prefix: '',
    separator: '-',
    inputMode: 'AUTO',
    resetPeriod: 'YEARLY',
    padding: 1,
    yearPattern: 'YYYY',
  },
  {
    // Mã hồ sơ theo hệ cũ: `năm-stt` (vd 2026-9893). Không tiền tố, không đệm số 0.
    // Trước đây là `VA-<năm>-<STT đệm 5>`; đổi để thống nhất với đơn thư và vụ việc, và để
    // khớp 1.652/1.672 vụ án di trú vốn đã mang dạng `năm-stt`.
    // LƯU Ý: CASE nằm trong FORCE_REFRESH_TYPES nên bản gieo GHI ĐÈ mẫu đang chạy — sửa ở
    // đây là bắt buộc, sửa mỗi cơ sở dữ liệu sẽ bị hoàn tác ở lần gieo kế tiếp.
    name: 'Mã vụ án',
    documentType: 'CASE',
    prefix: '',
    separator: '-',
    inputMode: 'AUTO',
    resetPeriod: 'YEARLY',
    padding: 1,
    yearPattern: 'YYYY',
  },
  {
    name: 'Mã đề xuất',
    documentType: 'PROPOSAL',
    prefix: 'DX',
    separator: '-',
    inputMode: 'AUTO',
    resetPeriod: 'YEARLY',
    padding: 5,
    yearPattern: 'YYYY',
  },
  {
    name: 'Số ủy thác',
    documentType: 'DELEGATION',
    prefix: 'UT',
    separator: '/',
    inputMode: 'AUTO',
    resetPeriod: 'YEARLY',
    padding: 4,
    yearPattern: 'YYYY',
  },
  {
    name: 'Mã vật chứng',
    documentType: 'EVIDENCE',
    prefix: 'VC',
    separator: '-',
    inputMode: 'AUTO_WITH_OVERRIDE',
    resetPeriod: 'YEARLY',
    padding: 3,
    yearPattern: 'YYYY',
  },
  {
    name: 'Số ủy thác điều tra',
    documentType: 'UTDT',
    prefix: 'UTDT',
    separator: '-',
    inputMode: 'AUTO',
    resetPeriod: 'YEARLY',
    padding: 5,
    yearPattern: 'YYYY',
  },
  // v0.47 PR1 T4 — 4 series for Document Template Engine v1.0.
  // Format example: "5931/ĐX-PC02-Đ1" (counter / prefix-org-team).
  // Team code is HARDCODED "Đ1" for now — PR2 will swap to a FORMULA segment once
  // source-resolver gains lookup:teams.code (resolves via user → UserTeam → Team).
  // The 6 docx render variants share 4 numbering series:
  //   PHIEU_DE_XUAT       → ĐX   (Phiếu đề xuất)
  //   PHIEU_CHUYEN        → PC   (Phiếu chuyển nguồn tin + Phiếu chuyển đơn)
  //   THONG_BAO           → TB   (Thông báo chuyển đơn + Thông báo trả lại đơn)
  //   HUONG_DAN           → HD   (Thông báo hướng dẫn khởi kiện)
  {
    name: 'Số Phiếu đề xuất',
    documentType: 'PHIEU_DE_XUAT',
    prefix: 'ĐX-PC02-Đ1',
    separator: '/',
    inputMode: 'AUTO',
    resetPeriod: 'YEARLY',
    padding: 4,
    yearPattern: 'YYYY',
  },
  {
    name: 'Số Phiếu chuyển',
    documentType: 'PHIEU_CHUYEN',
    prefix: 'PC-PC02-Đ1',
    separator: '/',
    inputMode: 'AUTO',
    resetPeriod: 'YEARLY',
    padding: 4,
    yearPattern: 'YYYY',
  },
  {
    name: 'Số Thông báo',
    documentType: 'THONG_BAO',
    prefix: 'TB-PC02-Đ1',
    separator: '/',
    inputMode: 'AUTO',
    resetPeriod: 'YEARLY',
    padding: 4,
    yearPattern: 'YYYY',
  },
  {
    name: 'Số Thông báo Hướng dẫn',
    documentType: 'HUONG_DAN',
    prefix: 'HD-PC02-Đ1',
    separator: '/',
    inputMode: 'AUTO',
    resetPeriod: 'YEARLY',
    padding: 4,
    yearPattern: 'YYYY',
  },
  {
    // Phiếu yêu cầu of a ward assignment decision: `0003/PYC-PC02-Đ1`, four digits as the system's other slips above
    // (the owner's decision of 17/11/2026: numbered by the standard of the system). Allocated once per decision when
    // the slip is issued; a number written by hand (`1949A/PYC-PC02-Đ1`) does not consume one. A series seeded
    // earlier without padding is brought to four digits by migration 20261128030000_ward_slip_number_padding.
    name: 'Số Phiếu yêu cầu (hồ sơ phân công phường/xã)',
    documentType: 'PHIEU_YEU_CAU',
    prefix: 'PYC-PC02-Đ1',
    separator: '/',
    inputMode: 'AUTO',
    resetPeriod: 'YEARLY',
    padding: 4,
    yearPattern: 'YYYY',
  },
  {
    name: 'Số Biên nhận',
    documentType: 'BIEN_NHAN',
    prefix: 'BN-PC02-Đ1',
    separator: '/',
    inputMode: 'AUTO',
    resetPeriod: 'YEARLY',
    padding: 5,
    yearPattern: 'YYYY',
  },
];

// v0.47 PR1 T4 — series that do NOT participate in existing counter backfill
// (no matching existing column on Petition/Case/Incident). Skipped by
// getMaxSeqForYear; counter starts at 0 (next render → 1).
const NEW_V047_SERIES = new Set([
  'PHIEU_DE_XUAT',
  'PHIEU_CHUYEN',
  'THONG_BAO',
  'HUONG_DAN',
  'BIEN_NHAN',
  'PHIEU_YEU_CAU',
]);

// Loại buộc cập-nhật-lại template khi seed (dù đã tồn tại) — để đổi chuẩn cũ sang chuẩn mới.
// CASE: đổi "Mã hồ sơ" HS-YYYY-NNN → "Mã vụ án" VA-YYYY-NNNNN theo yêu cầu chuẩn hoá.
const FORCE_REFRESH_TYPES = new Set<string>([...NEW_V047_SERIES, 'CASE']);

function buildSegments(spec: TemplateSpec) {
  // v0.47 PR1 T4 — new series use [COUNTER, LITERAL prefix] order with no
  // explicit year segment (year is implicit via YEARLY reset). Produces
  // "5931/ĐX-PC02-Đ1" instead of the legacy "DT-2026-00001" shape.
  if (NEW_V047_SERIES.has(spec.documentType)) {
    return [
      { type: 'COUNTER' },
      { type: 'LITERAL', value: spec.prefix },
    ];
  }
  // Mã hồ sơ (đơn thư / vụ việc / vụ án) theo hệ cũ là `năm-stt`, KHÔNG tiền tố — khai
  // `prefix: ''` thì bỏ hẳn đoạn LITERAL thay vì sinh ra một gạch nối mồ côi ở đầu mã.
  return [
    ...(spec.prefix ? [{ type: 'LITERAL', value: spec.prefix }] : []),
    { type: 'FORMULA', fn: 'FORMAT', source: 'NOW', pattern: spec.yearPattern },
    { type: 'COUNTER' },
  ];
}

/**
 * `yearStartsOn`: what the template has (refresh of an existing one: kept as stored, absent stays absent), or the
 * unit's start day for a template created now. Only a yearly counter has a numbering year.
 */
function buildCounterConfig(spec: TemplateSpec, yearStartsOn: YearStart | undefined) {
  return {
    resetPeriod: spec.resetPeriod,
    minValue: 1,
    maxValue: 99999,
    padding: spec.padding,
    ...(spec.resetPeriod === 'YEARLY' && yearStartsOn ? { yearStartsOn } : {}),
  };
}

async function getMaxSeqForYear(prisma: PrismaClient, documentType: string, year: number): Promise<number> {
  // v0.47 PR1 T4 — new series have no existing column to backfill from;
  // start counter at 0 so first render yields ...001.
  if (NEW_V047_SERIES.has(documentType)) return 0;

  // Dữ liệu mang HAI định dạng mã: `2026-9895` (hiện hành) và `DT-2026-00001` (cũ, còn
  // sót). Chỉ tìm theo một dạng là bỏ sót phần lớn bản ghi và khởi tạo bộ đếm quá thấp —
  // đúng cái đã gây sự cố không lưu được đơn thư ngày 25/08/2026.
  const dangCu = `${getPrefix(documentType)}-${year}-`;
  const dangMoi = `${year}-`;
  const haiDang = [{ startsWith: dangMoi }, { startsWith: dangCu }];

  try {
    if (documentType === 'INCIDENT') {
      const rows = await prisma.incident.findMany({
        where: { OR: haiDang.map((c) => ({ code: c })) },
        select: { code: true },
      });
      return extractMax(rows.map((r: { code: string }) => r.code));
    }

    if (documentType === 'PETITION') {
      const rows = await prisma.petition.findMany({
        where: { OR: haiDang.map((c) => ({ stt: c })) },
        select: { stt: true },
      });
      return extractMax(rows.map((r: { stt: string }) => r.stt));
    }

    if (documentType === 'WARD_ASSIGNMENT') {
      const rows = await prisma.wardAssignment.findMany({
        where: { code: { startsWith: dangMoi } },
        select: { code: true },
      });
      return extractMax(rows.flatMap((r: { code: string | null }) => (r.code ? [r.code] : [])));
    }

    if (documentType === 'CASE') {
      const rows = await (prisma as any).case.findMany({
        where: { OR: haiDang.map((c) => ({ caseCode: c })) },
        select: { caseCode: true },
      });
      return extractMax(rows.filter((r: { caseCode: string | null }) => r.caseCode).map((r: { caseCode: string }) => r.caseCode));
    }
  } catch {
    // Table may be empty or field missing — start from 0
  }

  return 0;
}

function getPrefix(documentType: string): string {
  const map: Record<string, string> = {
    INCIDENT: 'VV',
    PETITION: 'DT',
    CASE: 'VA',
    PROPOSAL: 'DX',
    DELEGATION: 'UT',
    EVIDENCE: 'VC',
    UTDT: 'UTDT',
  };
  return map[documentType] ?? '';
}

function extractMax(codes: string[]): number {
  let max = 0;
  for (const code of codes) {
    const parts = code.split(/[-/]/);
    const seq = parseInt(parts[parts.length - 1] ?? '0', 10);
    if (!isNaN(seq) && seq > max) max = seq;
  }
  return max;
}

export async function seedDocumentNumbers(prisma: PrismaClient): Promise<number> {
  let created = 0;

  // Find any SUPER_ADMIN or ADMIN user to use as createdById
  const admin = await (prisma as any).user.findFirst({
    where: { role: { name: { in: ['SUPER_ADMIN', 'ADMIN'] } } },
    select: { id: true },
  });

  if (!admin) {
    console.error('✖ No ADMIN user found — document number templates cannot be seeded without an admin user');
    process.exit(1);
  }

  for (const spec of TEMPLATES) {
    // Skip if active template already exists for this documentType
    const existing = await (prisma as any).documentNumberTemplate.findFirst({
      where: { documentType: spec.documentType, isActive: true },
      select: { id: true, counterConfig: true },
    });

    let templateId: string;
    // The counter config the template has after this seed: decides which period the counter row below belongs to.
    let counterConfig: ReturnType<typeof buildCounterConfig>;

    if (existing) {
      templateId = existing.id;
      // v0.47 PR1 T4 — force-refresh segments + counterConfig for new series so
      // that PR2's FORMULA-segment rewrite propagates to existing rows (skip
      // behavior would lock in the PR1 hardcoded "Đ1" suffix forever).
      // Legacy templates keep the skip-on-exists behavior to preserve admin edits.
      const stored = (existing.counterConfig ?? {}) as { yearStartsOn?: YearStart };
      if (FORCE_REFRESH_TYPES.has(spec.documentType)) {
        counterConfig = buildCounterConfig(spec, stored.yearStartsOn);
        await (prisma as any).documentNumberTemplate.update({
          where: { id: existing.id },
          data: {
            name: spec.name,
            segments: buildSegments(spec),
            counterConfig,
            separator: spec.separator,
            inputMode: spec.inputMode,
          },
        });
        console.log(`  ↻ Refreshed "${spec.name}" (${spec.documentType})`);
      } else {
        counterConfig = { ...(existing.counterConfig as ReturnType<typeof buildCounterConfig>) };
        console.log(`  → Template "${spec.name}" (${spec.documentType}) already exists, skipping create`);
      }
    } else {
      counterConfig = buildCounterConfig(spec, undefined);
      const tpl = await (prisma as any).documentNumberTemplate.create({
        data: {
          name: spec.name,
          documentType: spec.documentType,
          isActive: true,
          separator: spec.separator,
          inputMode: spec.inputMode,
          segments: buildSegments(spec),
          counterConfig,
          createdById: admin.id,
        },
        select: { id: true },
      });
      templateId = tpl.id;
      created++;
      console.log(`  ✔ Created template "${spec.name}" (${spec.documentType})`);
    }

    // Initialise the counter of the CURRENT period of the template (its numbering year) — only if none exists yet.
    // Before 16/12/2026 this used the UTC calendar year, which would open the wrong year's row near New Year.
    const periodKey = counterPeriodKey(
      counterConfig as { resetPeriod: ResetPeriod },
      new Date(),
      await readNumberingYearStart(prisma),
    );
    const YEAR = Number(periodKey);
    const existingCounter = await (prisma as any).documentNumberCounter.findUnique({
      where: { templateId_periodKey: { templateId, periodKey } },
      select: { id: true, currentValue: true },
    });

    if (!existingCounter) {
      const maxSeq = await getMaxSeqForYear(prisma, spec.documentType, YEAR);
      await (prisma as any).documentNumberCounter.create({
        data: {
          templateId,
          periodKey,
          currentValue: maxSeq,
        },
      });
      console.log(
        `  ✔ Initialised counter for ${spec.documentType} / ${periodKey} → currentValue = ${maxSeq}`,
      );
    } else {
      console.log(
        `  → Counter for ${spec.documentType} / ${periodKey} already exists (value=${existingCounter.currentValue}), skipping`,
      );
    }
  }

  return created;
}

// Test-only re-exports (kept at module bottom to avoid disturbing the
// public CLI surface). Used by seed-document-numbers.spec.ts to validate
// the static config shape without spinning up a DB.
export const TEMPLATES_FOR_TEST = TEMPLATES;
export const buildSegmentsForTest = buildSegments;
export const buildCounterConfigForTest = buildCounterConfig;

// Standalone CLI entry point
if (require.main === module) {
  const connectionString = process.env['DATABASE_URL'];
  if (!connectionString) {
    console.error('✖ DATABASE_URL environment variable is not set');
    process.exit(1);
  }
  const adapter = new PrismaPg({ connectionString });
  const prisma = new PrismaClient({ adapter });

  seedDocumentNumbers(prisma)
    .then((count) => {
      console.log(`\n✔ Document number seed complete: ${count} new templates created`);
    })
    .catch((e: unknown) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => {
      void prisma.$disconnect();
    });
}
