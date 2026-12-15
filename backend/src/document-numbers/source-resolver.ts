import type { ResolutionContext } from './types';

const CTX_FIELD_MAP: Record<string, keyof ResolutionContext | 'userId'> = {
  workId: 'workId',
  username: 'username',
  departmentId: 'departmentId',
  id: 'userId',
};

const LOOKUP_TABLE_MAP: Record<string, keyof ResolutionContext> = {
  cases: 'caseId',
  incidents: 'incidentId',
  petitions: 'petitionId',
  directories: 'departmentId',
};

const PRISMA_MODEL_MAP: Record<string, string> = {
  cases: 'case',
  incidents: 'incident',
  petitions: 'petition',
  directories: 'directory',
};

const LOOKUP_FIELD_ALLOWLIST: Record<string, Set<string>> = {
  cases: new Set(['crime', 'caseType', 'name', 'status']),
  incidents: new Set(['incidentType', 'code', 'status']),
  petitions: new Set(['stt', 'status', 'petitionType']),
  directories: new Set(['code', 'name', 'shortName']),
};

/** The one call of a Prisma delegate this resolver makes: read one row by its key, selected columns only. */
type FindUnique = (args: {
  where: Record<string, string>;
  select: Record<string, true>;
}) => Promise<Record<string, unknown> | null>;

export async function resolveSource(
  source: string,
  ctx: ResolutionContext,
  /** The Prisma client or transaction: only `<model>.findUnique` is used. */
  prisma: unknown,
  /** The instant the number is given: the caller reads the clock once for the counter's period and for this. */
  now: Date = new Date(),
): Promise<Date | string | number> {
  if (source === 'NOW') {
    return now;
  }

  if (source.startsWith('ctx:Login.')) {
    const field = source.slice('ctx:Login.'.length);
    if (!(field in CTX_FIELD_MAP)) {
      throw new Error(`Unknown ctx:Login field: ${field}`);
    }
    const ctxKey = CTX_FIELD_MAP[field];
    return ctx[ctxKey] ?? '';
  }

  if (source.startsWith('lookup:')) {
    const rest = source.slice('lookup:'.length); // "cases.crime"
    const dotIdx = rest.indexOf('.');
    const tableName = rest.slice(0, dotIdx);
    const fieldName = rest.slice(dotIdx + 1);

    if (!(tableName in LOOKUP_TABLE_MAP)) {
      throw new Error(`Unknown lookup table: ${tableName}`);
    }
    if (!LOOKUP_FIELD_ALLOWLIST[tableName]?.has(fieldName)) {
      throw new Error(
        `Field "${fieldName}" is not allowed for lookup table "${tableName}"`,
      );
    }

    const ctxKey = LOOKUP_TABLE_MAP[tableName];
    const entityId = ctx[ctxKey];
    if (!entityId) return '';

    const modelName = PRISMA_MODEL_MAP[tableName];
    const delegate = (prisma as Record<string, { findUnique: FindUnique }>)[
      modelName
    ];
    const record = await delegate.findUnique({
      where: { id: entityId },
      select: { [fieldName]: true },
    });

    if (!record) return '';
    return (record[fieldName] as string | number | null | undefined) ?? '';
  }

  if (source.startsWith('setting:')) {
    const key = source.slice('setting:'.length);
    const settings = (prisma as { systemSetting: { findUnique: FindUnique } })
      .systemSetting;
    const record = await settings.findUnique({
      where: { key },
      select: { value: true },
    });
    return (record?.value as string | null | undefined) ?? '';
  }

  throw new Error(`Unknown source type: ${source}`);
}
