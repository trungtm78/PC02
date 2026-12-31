import {
  PERMISSION_RESOURCES,
  allowedDepths,
  resourceOfPermission,
} from '../../../prisma/permission-resources';
import type { Reach } from '../engine/types';
import type { TemplateDoc } from './documents';

/**
 * Three templates to start from, built from what the officer ROLE holds in this database (not from a list written
 * here, which would go stale the day a permission is added):
 *
 *   STARTER_AS_TODAY   everything the role holds, reaching as far as it does today (the team, the teams under it);
 *   STARTER_OWN_ONLY   the same permissions, on the person's own records only;
 *   STARTER_VIEW_ONLY  opening screens and records, changing nothing;
 *   STARTER_LEADERSHIP the leadership group: sees EVERY petition, incident and case and the steps of the processing flow
 *                      whatever the unit, changes nothing (the template adds no write; a person who also sits in another
 *                      unit keeps what that unit gives them: permissions are the union of the units).
 *                      It also sees both registers, rates their entries and exports them in full (no add, change or delete).
 *   STARTER_WARD_SUBMIT a ward or commune unit: enters, submits, corrects and withdraws its own requests for an
 *                      assignment (its team, its people), decides none of them.
 *   STARTER_WARD_REVIEW the reviewers of PC02: see and decide every ward unit's request, see matches in other units,
 *                      edit no request (a request is corrected by the unit that submitted it).
 *   STARTER_WARD_INTAKE the shared desk at PC02: ward officers enter their unit's requests on one account; it reaches
 *                      its own records only, and the `intake` marker lets it enter for any ward unit and hides a request
 *                      once submitted.
 *   STARTER_TEAM_ONLY  everything the role holds, on records of exactly the person's team plus their own records
 *                      (TEAM_OWN): a unit sees only its own work, and what an officer entered without a team stays
 *                      visible to them. Never the teams under it, never another person's unassigned records.
 *
 *   STARTER_PROCESSING_UNIT a unit that processes petitions: `processingUnitTemplate` of STARTER_TEAM_ONLY. It sees the
 *                      petitions of its team, reports their results, and changes only those entered for the team. It
 *                      enters ward requests as the shared desk does (STARTER_WARD_INTAKE).
 *
 *   STARTER_STAY_OFFICER the custody officer of the suspension and discontinuation registers ("Sổ: cán bộ"): sees, adds,
 *                      changes, restores and rates entries across the team tree, deletes only what is theirs; no Excel
 *                      import, no limitation adjustment, no full export.
 *   STARTER_STAY_LEADER the team leader of the registers ("Sổ: tổ trưởng"): every permission of both registers across the
 *                      team tree.
 *
 * The three ward templates and the two register templates are not built from the officer role either: the role holds
 * nothing about them.
 *
 * They are ordinary templates once created: renamed, edited, archived, deleted like any other. The names are data
 * (an administrator renames them), which is why they are written here and not in a locale file.
 */
export const STARTER_TEMPLATES = [
  {
    code: 'STARTER_AS_TODAY',
    name: 'Cán bộ (như hiện nay)',
    description: 'Mọi quyền của vai trò cán bộ, phạm vi cả tổ như hiện nay.',
  },
  {
    code: 'STARTER_OWN_ONLY',
    name: 'Chỉ hồ sơ của mình',
    description:
      'Các quyền của vai trò cán bộ, chỉ trên hồ sơ do chính mình phụ trách.',
  },
  {
    code: 'STARTER_VIEW_ONLY',
    name: 'Chỉ xem',
    description:
      'Chỉ mở màn hình và xem hồ sơ trong phạm vi cả tổ, không thêm, sửa, xoá.',
  },
  {
    code: 'STARTER_LEADERSHIP',
    name: 'Lãnh đạo: xem toàn bộ, không sửa',
    description:
      'Xem toàn bộ đơn thư, vụ việc, vụ án, hồ sơ phân công phường/xã, Sổ Tạm đình chỉ, Sổ Đình chỉ và các bước xử lý của mọi đơn vị; ghi nhận rà soát và xuất Excel đầy đủ hai sổ. Không có quyền thêm, sửa, xoá.',
  },
  {
    code: 'STARTER_WARD_SUBMIT',
    name: 'Phường/xã: trình phân công',
    description:
      'Lập, trình, sửa, trình lại và rút lại hồ sơ phân công của đơn vị mình. Không duyệt.',
  },
  {
    code: 'STARTER_WARD_REVIEW',
    name: 'PC02: thẩm định phân công',
    description:
      'Xem và thẩm định hồ sơ phân công của mọi phường/xã, xem đối tượng trùng ở đơn vị khác. Không sửa nội dung hồ sơ.',
  },
  {
    code: 'STARTER_WARD_INTAKE',
    name: 'PC02: bàn nhập hồ sơ phường/xã',
    description:
      'Tài khoản dùng chung để cán bộ phường/xã nhập hồ sơ phân công cho đơn vị mình tại PC02. Trình duyệt xong thì không còn thấy hồ sơ. Không duyệt.',
  },
  {
    code: 'STARTER_TEAM_ONLY',
    name: 'Cán bộ: chỉ tổ mình',
    description:
      'Mọi quyền của vai trò cán bộ, nhưng chỉ trên hồ sơ giao cho đúng tổ mình và hồ sơ do chính mình nhập hoặc phụ trách. Không thấy hồ sơ của tổ khác, của tổ cấp dưới, hay hồ sơ chưa giao tổ do người khác nhập.',
  },
  {
    code: 'STARTER_PROCESSING_UNIT',
    name: 'Đơn vị xử lý: chỉ nhập kết quả',
    description:
      'Đơn thư: xem đơn được giao, đơn xử lý và đơn do đơn vị tạo; nhập kết quả xử lý; chỉ sửa, xoá, chuyển đổi đơn do đơn vị tạo hoặc do chính mình nhập. Hồ sơ phân công phường/xã: nhập thay phường/xã, chỉ thấy hồ sơ do chính mình nhập. Các quyền khác như mẫu mà đơn vị đang dùng.',
  },
  {
    code: 'STARTER_STAY_OFFICER',
    name: 'Sổ: cán bộ',
    description:
      'Cán bộ quản lý hồ sơ trong Sổ Tạm đình chỉ và Sổ Đình chỉ: xem, thêm, sửa, phục hồi, ghi nhận rà soát trong cả tổ; chỉ xoá bản ghi của mình. Không nhập Excel, không sửa tay thời hiệu, không xuất Excel đầy đủ. Mẫu chỉ gồm quyền của hai sổ và thay mẫu tổ đang dùng: tổ còn làm Đơn thư, Vụ việc, Vụ án thì sao chép mẫu đang dùng rồi thêm quyền sổ vào bản sao.',
  },
  {
    code: 'STARTER_STAY_LEADER',
    name: 'Sổ: tổ trưởng',
    description:
      'Tổ trưởng trong Sổ Tạm đình chỉ và Sổ Đình chỉ: mọi thao tác của hai sổ trong cả tổ, gồm nhập Excel, sửa tay thời hiệu và xuất Excel đầy đủ. Mẫu chỉ gồm quyền của hai sổ và thay mẫu tổ đang dùng: tổ còn làm Đơn thư, Vụ việc, Vụ án thì sao chép mẫu đang dùng rồi thêm quyền sổ vào bản sao.',
  },
] as const;

export type StarterCode = (typeof STARTER_TEMPLATES)[number]['code'];

const VIEW_PERMISSIONS = new Set<string>(
  PERMISSION_RESOURCES.flatMap((resource) =>
    resource.basic.view ? [resource.basic.view] : [],
  ),
);

/**
 * What the leadership group sees: the three kinds of record and the steps of their flows. Written here and not read from
 * the officer role, which holds none of the step permissions; a screen added later (the backlog by unit) adds its view
 * permission to this list.
 */
export const LEADERSHIP_PERMISSIONS: readonly string[] = [
  'read:Petition',
  'read:Incident',
  'read:Case',
  'read:ProcessingStep',
  'read:WardAssignment',
  'read:SuspensionEntry',
  'read:DiscontinuationEntry',
  'recordReview:SuspensionEntry',
  'recordReview:DiscontinuationEntry',
  'exportFull:SuspensionEntry',
  'exportFull:DiscontinuationEntry',
];

/** The two registers hold the same permissions, so a list is written once for both. */
const REGISTER_SUBJECTS = ['SuspensionEntry', 'DiscontinuationEntry'] as const;
const registerPairs = (actions: readonly string[]): string[] =>
  REGISTER_SUBJECTS.flatMap((subject) =>
    actions.map((action) => `${action}:${subject}`),
  );

/** The custody officer of the registers (SPEC section 2): no `import`, `adjustLimitation` or `exportFull`. */
export const STAY_OFFICER_PERMISSIONS: readonly string[] = registerPairs([
  'read',
  'write',
  'edit',
  'delete',
  'restore',
  'recordReview',
]);

/** An officer deletes only the entries they keep themselves; every other permission of the template reaches the team tree. */
export const STAY_OFFICER_OWN_ONLY: readonly string[] = registerPairs([
  'delete',
]);

/** The team leader of the registers (SPEC section 2): all nine permissions of both. */
export const STAY_LEADER_PERMISSIONS: readonly string[] = registerPairs([
  'read',
  'write',
  'edit',
  'delete',
  'import',
  'restore',
  'recordReview',
  'adjustLimitation',
  'exportFull',
]);

/** A ward unit's own requests: as far as its team reaches (the team, its people), never another unit's. */
export const WARD_SUBMIT_PERMISSIONS: readonly string[] = [
  'read:WardAssignment',
  'write:WardAssignment',
  'edit:WardAssignment',
  'delete:WardAssignment',
];

/** The reviewers of PC02: every ward unit's request; no `edit` (a request is corrected by the unit that submitted it). */
export const WARD_REVIEW_PERMISSIONS: readonly string[] = [
  'read:WardAssignment',
  'review:WardAssignment',
  'matchSubjects:WardAssignment',
];

/**
 * The shared desk at PC02: its own records only (never another account's), plus the marker. Entering for any ward unit
 * and hiding what was submitted come from the marker, not from a wider reach: nothing outside the ward module sees more
 * than "own".
 */
export const WARD_INTAKE_PERMISSIONS: readonly string[] = [
  'read:WardAssignment',
  'write:WardAssignment',
  'edit:WardAssignment',
  'delete:WardAssignment',
  'intake:WardAssignment',
];

/** A permission about records can be limited to them; any other is held or not. */
const limitable = (permission: string): boolean =>
  allowedDepths(permission).includes('OWN');

/** A template written here, not read from a role: every listed permission the catalogue knows, at one reach. */
const fixed = (
  permissions: readonly string[],
  reach: Reach,
): Record<string, Reach> =>
  Object.fromEntries(
    permissions
      .filter((permission) => resourceOfPermission(permission))
      .map((permission) => [permission, limitable(permission) ? reach : 'ALL']),
  );

/** What a unit that processes petitions may do with them, whatever its template said about petitions before. */
const PROCESSING_UNIT_PETITIONS: Readonly<Record<string, Reach>> = {
  'read:Petition': 'TEAM_OWN',
  'reportResult:Petition': 'TEAM_OWN',
  'write:Petition': 'TEAM_CREATED',
  'edit:Petition': 'TEAM_CREATED',
  'delete:Petition': 'TEAM_CREATED',
};

/**
 * The template of a processing unit, from the entries of the template the unit uses now: the petition part is replaced
 * (SPEC BR-06, BR-27), the ward part becomes that of the shared desk (a unit enters ward requests and reaches its own
 * only: owner, 31/12/2026), and everything else is copied as it is (administrators may have changed it).
 */
export function processingUnitTemplate(
  current: Readonly<Record<string, Reach>>,
): Record<string, Reach> {
  return {
    ...Object.fromEntries(
      Object.entries(current).filter(
        ([permission]) =>
          !['petitions', 'wardAssignments'].includes(
            resourceOfPermission(permission)?.key ?? '',
          ),
      ),
    ),
    ...PROCESSING_UNIT_PETITIONS,
    ...fixed(WARD_INTAKE_PERMISSIONS, 'OWN'),
  };
}

/** The starter templates as documents, from the permissions (`action:subject`) the officer role holds. */
export function starterTemplates(
  rolePermissions: readonly string[],
): Record<StarterCode, TemplateDoc> {
  // Only what the catalogue knows can be put in a template; the rest could not be shown or validated.
  const known = [...new Set(rolePermissions)]
    .filter((permission) => resourceOfPermission(permission))
    .sort();
  const entries = (
    keep: (permission: string) => boolean,
    reach: Reach,
  ): Record<string, Reach> =>
    Object.fromEntries(
      known
        .filter(keep)
        .map((permission) => [
          permission,
          limitable(permission) ? reach : 'ALL',
        ]),
    );
  const doc = (code: StarterCode, body: Record<string, Reach>): TemplateDoc => {
    const meta = STARTER_TEMPLATES.find((t) => t.code === code)!;
    return {
      code,
      name: meta.name,
      description: meta.description,
      status: 'ACTIVE',
      entries: body,
    };
  };
  return {
    STARTER_AS_TODAY: doc(
      'STARTER_AS_TODAY',
      entries(() => true, 'TEAM_TREE'),
    ),
    STARTER_OWN_ONLY: doc(
      'STARTER_OWN_ONLY',
      entries(() => true, 'OWN'),
    ),
    STARTER_VIEW_ONLY: doc(
      'STARTER_VIEW_ONLY',
      entries((permission) => VIEW_PERMISSIONS.has(permission), 'TEAM_TREE'),
    ),
    // Not built from the officer role: every permission of the list that the catalogue knows, at the given reach.
    STARTER_LEADERSHIP: doc(
      'STARTER_LEADERSHIP',
      fixed(LEADERSHIP_PERMISSIONS, 'ALL'),
    ),
    STARTER_WARD_SUBMIT: doc(
      'STARTER_WARD_SUBMIT',
      fixed(WARD_SUBMIT_PERMISSIONS, 'TEAM_TREE'),
    ),
    STARTER_WARD_REVIEW: doc(
      'STARTER_WARD_REVIEW',
      fixed(WARD_REVIEW_PERMISSIONS, 'ALL'),
    ),
    STARTER_WARD_INTAKE: doc(
      'STARTER_WARD_INTAKE',
      fixed(WARD_INTAKE_PERMISSIONS, 'OWN'),
    ),
    STARTER_TEAM_ONLY: doc(
      'STARTER_TEAM_ONLY',
      entries(() => true, 'TEAM_OWN'),
    ),
    STARTER_PROCESSING_UNIT: doc(
      'STARTER_PROCESSING_UNIT',
      processingUnitTemplate(entries(() => true, 'TEAM_OWN')),
    ),
    STARTER_STAY_OFFICER: doc('STARTER_STAY_OFFICER', {
      ...fixed(STAY_OFFICER_PERMISSIONS, 'TEAM_TREE'),
      ...fixed(STAY_OFFICER_OWN_ONLY, 'OWN'),
    }),
    STARTER_STAY_LEADER: doc(
      'STARTER_STAY_LEADER',
      fixed(STAY_LEADER_PERMISSIONS, 'TEAM_TREE'),
    ),
  };
}
