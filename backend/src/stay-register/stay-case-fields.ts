import type { Prisma } from '@prisma/client';
import {
  isPublishedFieldSchema,
  redactCaseFieldPolicies,
} from '../cases/governance/case-native-field-policy';

/**
 * `values` of a case (keyed by the case's own column names: the policy matches on them) without the fields the case's
 * pinned definition restricts for a person who has, or has not, sensitive access: the redaction of the case screens.
 * A pinned definition that cannot be applied gives nothing. A case with no definition restricts nothing.
 */
export async function caseFieldsFor<T extends object>(
  db: Prisma.TransactionClient,
  definitionVersionId: string | null,
  values: T,
  hasSensitive: () => Promise<boolean>,
): Promise<Partial<T>> {
  if (!definitionVersionId) return values;
  const schema = await db.caseFieldDefinitionVersion.findUnique({
    where: { id: definitionVersionId },
  });
  if (!schema || !isPublishedFieldSchema(schema)) return {};
  return redactCaseFieldPolicies(
    values,
    schema.definition,
    await hasSensitive(),
  );
}
