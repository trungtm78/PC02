/**
 * The catalogue of screens and functions a team can be given, for "permissions by team".
 *
 * `seed-permissions.ts` lists the raw `action:subject` pairs the route guards check. That list says nothing a person
 * setting permissions can use: which pairs make up "Đơn thư", which of them is "Thêm", whether "Xem" can be limited
 * to one's own records. This file says it, once: every seeded pair belongs to exactly one resource here (gate:
 * `src/authz/permission-resources.gate.spec.ts`), so nothing can be granted that the screen cannot show, and nothing
 * the guards check is missing from the screen.
 *
 * No display text lives here: the screen names a resource and a capability by their keys
 * (`frontend/src/locales/permissions.vi.ts`).
 *
 * Located in `prisma/` for the same reason as `seed-permissions.ts`: the deploy bundle runs seeds from this folder.
 */

/** A permission as the guards and `/auth/me` write it. */
export type PermissionKey = `${string}:${string}`;

/**
 * How far a grant reaches over records.
 *   NONE       not granted
 *   OWN        records the person owns (see `RecordScope.ownerField`); never unassigned records
 *   TEAM_CREATED  (petitions only) OWN, plus the petitions entered FOR the very team that gives the grant, whoever of
 *              the team entered them; not the ones merely given to it
 *   TEAM       records assigned to the very team that gives the grant; never unassigned records. For a petition "of the
 *              team" means given to it, processed by it, or entered for it
 *   TEAM_OWN   TEAM and OWN together: the very team's records plus the person's own records wherever they are (one
 *              they entered without a team stays visible to them); never another person's unassigned records
 *   TEAM_TREE  that team, the teams under it, its members' records and unassigned records: what a member sees today
 *   ALL        every record
 *
 * The order is the rank (`depthRank`), used to show the widest one; whether one depth lies WITHIN another is asked of
 * `reachIncludes` (TEAM does not contain a person's own records elsewhere). TEAM_OWN reaches everything OWN and TEAM reach, and TEAM_TREE everything
 * TEAM_OWN reaches (a person is always among their team's people).
 */
export const PERMISSION_DEPTHS = [
  'NONE',
  'OWN',
  'TEAM_CREATED',
  'TEAM',
  'TEAM_OWN',
  'TEAM_TREE',
  'ALL',
] as const;
export type PermissionDepth = (typeof PERMISSION_DEPTHS)[number];

/** Narrowest to widest: a wider depth includes every narrower one. */
export const depthRank = (depth: PermissionDepth): number =>
  PERMISSION_DEPTHS.indexOf(depth);

/** What a depth is made of. TEAM_TREE is measured from the team too, so it holds everything short of ALL. */
const DEPTH_PARTS: Readonly<Record<PermissionDepth, readonly string[]>> = {
  NONE: [],
  OWN: ['own'],
  TEAM_CREATED: ['own', 'created'],
  TEAM: ['created', 'team'],
  TEAM_OWN: ['own', 'created', 'team'],
  TEAM_TREE: ['own', 'created', 'team', 'tree'],
  ALL: ['own', 'created', 'team', 'tree', 'all'],
};

/** True when every record `narrower` reaches is also reached by `wider` (the same person, the same team). */
export const reachIncludes = (
  wider: PermissionDepth,
  narrower: PermissionDepth,
): boolean =>
  DEPTH_PARTS[narrower].every((part) => DEPTH_PARTS[wider].includes(part));

export const RESOURCE_GROUPS = [
  'business',
  'reports',
  'catalogue',
  'admin',
] as const;
export type ResourceGroup = (typeof RESOURCE_GROUPS)[number];

/** The four things every screen of a resource can be allowed or not. A resource may lack some. */
export const BASIC_CAPABILITIES = ['view', 'create', 'edit', 'delete'] as const;
export type BasicCapability = (typeof BASIC_CAPABILITIES)[number];

export type RecordScope =
  /** Records of this resource carry their own team and owner. */
  | {
      kind: 'own';
      subject: string;
      ownerField: 'investigatorId' | 'enteredById' | 'custodyOfficerId';
    }
  /** A child of another resource's record: it is reached as far as its parent is. */
  | { kind: 'parent'; resource: string };

export interface PermissionResource {
  /** Stable key: stored in templates' history and used by the screen for the label. Never rename. */
  key: string;
  group: ResourceGroup;
  /** "Xem", "Thêm", "Sửa", "Xoá". Two capabilities may share one pair (a subject with a single `write`). */
  basic: Partial<Record<BasicCapability, PermissionKey>>;
  /** Anything else the resource can be allowed, by a stable key of its own. */
  extras?: Readonly<Record<string, PermissionKey>>;
  /** Present when the grant can be limited to OWN / TEAM / TEAM_OWN / TEAM_TREE; absent = the grant is all or nothing. */
  recordScope?: RecordScope;
  /** Pairs whose grant needs a reason (they reach personal data in bulk, or the permission system itself). */
  sensitive?: readonly PermissionKey[];
}

export const PERMISSION_RESOURCES: readonly PermissionResource[] = [
  // ── Business ──────────────────────────────────────────────────────────────────────────────────────────────────
  {
    key: 'petitions',
    group: 'business',
    basic: {
      view: 'read:Petition',
      create: 'write:Petition',
      edit: 'edit:Petition',
      delete: 'delete:Petition',
    },
    extras: {
      reportResult: 'reportResult:Petition',
      restore: 'restore:Petition',
      exportFull: 'export_full:Petition',
    },
    recordScope: {
      kind: 'own',
      subject: 'Petition',
      ownerField: 'enteredById',
    },
    sensitive: ['export_full:Petition'],
  },
  {
    // Hồ sơ phân công Công an cấp phường/xã. Reviewing and cross-unit matching are scoped actions of the subject
    // (`SCOPED_ACTIONS`): they reach records as far as their own grant does, not as far as editing.
    key: 'wardAssignments',
    group: 'business',
    basic: {
      view: 'read:WardAssignment',
      create: 'write:WardAssignment',
      edit: 'edit:WardAssignment',
      delete: 'delete:WardAssignment',
    },
    extras: {
      reviewAssignment: 'review:WardAssignment',
      matchSubjects: 'matchSubjects:WardAssignment',
      intakeDesk: 'intake:WardAssignment',
    },
    recordScope: {
      kind: 'own',
      subject: 'WardAssignment',
      ownerField: 'enteredById',
    },
    sensitive: ['matchSubjects:WardAssignment'],
  },
  {
    // Sổ Tạm đình chỉ. Reach is measured on the custody officer ("Cán bộ quản lý hồ sơ") of each entry and on its holding unit.
    key: 'suspensionEntries',
    group: 'business',
    basic: {
      view: 'read:SuspensionEntry',
      create: 'write:SuspensionEntry',
      edit: 'edit:SuspensionEntry',
      delete: 'delete:SuspensionEntry',
    },
    extras: {
      importEntries: 'import:SuspensionEntry',
      restoreEntry: 'restore:SuspensionEntry',
      recordReview: 'recordReview:SuspensionEntry',
      adjustLimitation: 'adjustLimitation:SuspensionEntry',
      exportFull: 'exportFull:SuspensionEntry',
    },
    recordScope: {
      kind: 'own',
      subject: 'SuspensionEntry',
      ownerField: 'custodyOfficerId',
    },
  },
  {
    // Sổ Đình chỉ. Reach is measured on the custody officer ("Cán bộ quản lý hồ sơ") of each entry and on its holding unit.
    key: 'discontinuationEntries',
    group: 'business',
    basic: {
      view: 'read:DiscontinuationEntry',
      create: 'write:DiscontinuationEntry',
      edit: 'edit:DiscontinuationEntry',
      delete: 'delete:DiscontinuationEntry',
    },
    extras: {
      importEntries: 'import:DiscontinuationEntry',
      restoreEntry: 'restore:DiscontinuationEntry',
      recordReview: 'recordReview:DiscontinuationEntry',
      adjustLimitation: 'adjustLimitation:DiscontinuationEntry',
      exportFull: 'exportFull:DiscontinuationEntry',
    },
    recordScope: {
      kind: 'own',
      subject: 'DiscontinuationEntry',
      ownerField: 'custodyOfficerId',
    },
  },
  {
    key: 'incidents',
    group: 'business',
    basic: {
      view: 'read:Incident',
      create: 'write:Incident',
      edit: 'edit:Incident',
      delete: 'delete:Incident',
    },
    extras: { restore: 'restore:Incident' },
    recordScope: {
      kind: 'own',
      subject: 'Incident',
      ownerField: 'investigatorId',
    },
  },
  {
    key: 'cases',
    group: 'business',
    basic: {
      view: 'read:Case',
      create: 'write:Case',
      edit: 'edit:Case',
      delete: 'delete:Case',
    },
    extras: { restore: 'restore:Case' },
    recordScope: { kind: 'own', subject: 'Case', ownerField: 'investigatorId' },
  },
  {
    key: 'subjects',
    group: 'business',
    basic: {
      view: 'read:Subject',
      create: 'write:Subject',
      edit: 'edit:Subject',
      delete: 'delete:Subject',
    },
    recordScope: { kind: 'parent', resource: 'cases' },
  },
  {
    key: 'lawyers',
    group: 'business',
    basic: {
      view: 'read:Lawyer',
      create: 'write:Lawyer',
      edit: 'edit:Lawyer',
      delete: 'delete:Lawyer',
    },
    recordScope: { kind: 'parent', resource: 'cases' },
  },
  {
    key: 'documents',
    group: 'business',
    basic: {
      view: 'read:Document',
      create: 'write:Document',
      edit: 'edit:Document',
      delete: 'delete:Document',
    },
    recordScope: { kind: 'parent', resource: 'cases' },
  },
  {
    key: 'calendar',
    group: 'business',
    basic: {
      view: 'read:Calendar',
      create: 'write:Calendar',
      edit: 'edit:Calendar',
      delete: 'delete:Calendar',
    },
  },
  {
    key: 'caseGovernance',
    group: 'business',
    basic: { view: 'read:CaseGovernance' },
    extras: {
      readSensitive: 'read_sensitive:CaseGovernance',
      operate: 'operate:CaseGovernance',
      review: 'review:CaseGovernance',
      publish: 'publish:CaseGovernance',
      share: 'share:CaseGovernance',
      download: 'download:CaseGovernance',
      manageAccess: 'manage_access:CaseGovernance',
      custody: 'custody:CaseGovernance',
      dispose: 'dispose:CaseGovernance',
    },
    sensitive: [
      'read_sensitive:CaseGovernance',
      'manage_access:CaseGovernance',
      'dispose:CaseGovernance',
    ],
  },

  // ── Reports ───────────────────────────────────────────────────────────────────────────────────────────────────
  {
    key: 'statutoryReports',
    group: 'reports',
    basic: {
      view: 'read:Report',
      create: 'write:Report',
      edit: 'write:Report',
    },
    extras: { approve: 'approve:Report' },
  },
  {
    key: 'dynamicReports',
    group: 'reports',
    basic: { view: 'read:DynamicReport' },
    extras: { manage: 'manage:DynamicReport', admin: 'admin:DynamicReport' },
  },
  {
    key: 'auditLog',
    group: 'reports',
    basic: { view: 'read:AuditLog' },
    sensitive: ['read:AuditLog'],
  },

  // ── Catalogues and rules ──────────────────────────────────────────────────────────────────────────────────────
  {
    key: 'directory',
    group: 'catalogue',
    basic: {
      view: 'read:Directory',
      create: 'write:Directory',
      edit: 'write:Directory',
      delete: 'delete:Directory',
    },
  },
  {
    key: 'deadlineRules',
    group: 'catalogue',
    basic: {
      view: 'read:DeadlineRuleVersion',
      create: 'write:DeadlineRuleVersion',
      edit: 'write:DeadlineRuleVersion',
    },
    extras: {
      approve: 'approve:DeadlineRuleVersion',
      withdrawOwn: 'withdraw_own:DeadlineRuleVersion',
      requestChanges: 'request_changes:DeadlineRuleVersion',
    },
  },
  {
    key: 'processingFlows',
    group: 'catalogue',
    basic: {
      view: 'read:ProcessingFlow',
      create: 'create:ProcessingFlow',
      edit: 'edit:ProcessingFlow',
      delete: 'delete:ProcessingFlow',
    },
    extras: {
      publishFlow: 'publish:ProcessingFlow',
      verifyLegal: 'verify:ProcessingFlow',
    },
  },
  {
    key: 'processingCalendar',
    group: 'catalogue',
    basic: { view: 'read:ProcessingCalendar', edit: 'edit:ProcessingCalendar' },
    extras: { confirmYear: 'confirm:ProcessingCalendar' },
  },
  {
    key: 'processingSteps',
    group: 'business',
    basic: { view: 'read:ProcessingStep' },
    extras: {
      assignFlow: 'assign:ProcessingStep',
      completeStep: 'complete:ProcessingStep',
      reopenStep: 'reopen:ProcessingStep',
      skipStep: 'skip:ProcessingStep',
      adjustDue: 'adjustDue:ProcessingStep',
      reportStep: 'report:ProcessingStep',
      opineStep: 'opine:ProcessingStep',
      approveStep: 'approve:ProcessingStep',
      extendStep: 'extend:ProcessingStep',
      nudgeStep: 'nudge:ProcessingStep',
    },
  },

  // ── Administration ────────────────────────────────────────────────────────────────────────────────────────────
  {
    key: 'users',
    group: 'admin',
    basic: {
      view: 'read:User',
      create: 'write:User',
      edit: 'write:User',
      delete: 'delete:User',
    },
    sensitive: ['write:User', 'delete:User'],
  },
  {
    key: 'roles',
    group: 'admin',
    basic: {
      view: 'read:Role',
      create: 'write:Role',
      edit: 'write:Role',
      delete: 'delete:Role',
    },
    sensitive: ['write:Role', 'delete:Role'],
  },
  {
    key: 'teams',
    group: 'admin',
    basic: {
      view: 'read:Team',
      create: 'write:Team',
      edit: 'edit:Team',
      delete: 'delete:Team',
    },
  },
  {
    key: 'settings',
    group: 'admin',
    basic: { view: 'read:Setting', edit: 'write:Setting' },
  },
  {
    key: 'llmConfig',
    group: 'admin',
    basic: { view: 'read:LlmConfig', edit: 'write:LlmConfig' },
    sensitive: ['write:LlmConfig'],
  },
  {
    key: 'backups',
    group: 'admin',
    basic: { view: 'read:Backup' },
    extras: { manageBackups: 'manage:Backup' },
    sensitive: ['manage:Backup'],
  },
  {
    key: 'ocrImport',
    group: 'admin',
    basic: {},
    extras: {
      use: 'use:OcrImport',
      sendInternal: 'sendInternal:OcrImport',
      sendCloud: 'sendCloud:OcrImport',
    },
    sensitive: ['sendCloud:OcrImport'],
  },
  {
    key: 'ocrQuality',
    group: 'admin',
    basic: { view: 'read:OcrQuality' },
  },
  {
    key: 'editWindow',
    group: 'admin',
    basic: {},
    extras: {
      reviewResetRequest: 'review_reset_request:EditWindowResetRequest',
    },
  },
];

/** Every pair of a resource, each once. */
export function pairsOf(resource: PermissionResource): PermissionKey[] {
  return [
    ...new Set([
      ...Object.values(resource.basic),
      ...Object.values(resource.extras ?? {}),
    ]),
  ];
}

const byKey = new Map(PERMISSION_RESOURCES.map((r) => [r.key, r]));
const byPair = new Map(
  PERMISSION_RESOURCES.flatMap((r) => pairsOf(r).map((p) => [p, r] as const)),
);

export const resourceByKey = (key: string): PermissionResource | undefined =>
  byKey.get(key);
export const resourceOfPermission = (
  pair: string,
): PermissionResource | undefined => byPair.get(pair as PermissionKey);

/**
 * The record subject a resource's reach is measured on: its own, or its parent's (a document is reached as far as
 * its case). Undefined = the resource has no per-record reach (its grants are all or nothing).
 */
export function scopeSubjectOf(
  resource: PermissionResource,
): string | undefined {
  const seen = new Set<string>();
  for (
    let r: PermissionResource | undefined = resource;
    r?.recordScope && !seen.has(r.key);
  ) {
    if (r.recordScope.kind === 'own') return r.recordScope.subject;
    seen.add(r.key);
    r = byKey.get(r.recordScope.resource);
  }
  return undefined;
}

/** The depths a pair may be granted at: every depth for a record-scoped resource, else only NONE or ALL. */
export function allowedDepths(pair: string): readonly PermissionDepth[] {
  const resource = resourceOfPermission(pair);
  const subject = resource && scopeSubjectOf(resource);
  if (!subject) return ['NONE', 'ALL'];
  // Only a petition remembers the unit it was entered for.
  return resource?.key === 'petitions'
    ? PERMISSION_DEPTHS
    : PERMISSION_DEPTHS.filter((depth) => depth !== 'TEAM_CREATED');
}

export const isSensitivePermission = (pair: string): boolean =>
  resourceOfPermission(pair)?.sensitive?.includes(pair as PermissionKey) ??
  false;
