import { BadRequestException } from '@nestjs/common';
import { CapDoToiPham } from '@prisma/client';
import type {
  CaseAccusedInput,
  CaseRegisterFields,
} from '../../stay-register/stay-register.service';
import { canonicalJson } from './case-governance.contract';
export type JsonObject = Record<string, unknown>;
export function object(value: unknown): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new BadRequestException('Object required');
  canonicalJson(value);
  return value as JsonObject;
}
export function nonblank(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 10000)
    throw new BadRequestException(`${name} required`);
  return value.trim();
}
export function civilDate(value: unknown): Date {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value))
    throw new BadRequestException('Complete YYYY-MM-DD date required');
  const date = new Date(value + 'T00:00:00.000Z');
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  )
    throw new BadRequestException('Invalid civil date');
  return date;
}
export function validateDecision(value: unknown) {
  const d = object(value);
  for (const field of ['dataQuality', 'dateQuality', 'effectiveDateQuality'])
    if (
      d[field] !== undefined &&
      d[field] !== 'VERIFIED' &&
      d[field] !== 'COMPLETE'
    )
      throw new BadRequestException(
        'Extracted, inferred or partial facts cannot establish a legal decision',
      );
  return {
    type: nonblank(d.type, 'Decision type'),
    number: nonblank(d.number, 'Decision number'),
    date: civilDate(d.date),
    effectiveDate: civilDate(d.effectiveDate),
    issuer: nonblank(d.issuer, 'Issuer'),
    signatory: nonblank(d.signatory, 'Signatory'),
    legalBasis: nonblank(d.legalBasis, 'Legal basis'),
    sourceDocumentId: nonblank(d.sourceDocumentId, 'Source document'),
  };
}
/**
 * The register's own cells an action that opens a stay entry may carry (`payload.register`, AC-27): the shape only.
 * Whether the team, officer, file status and subjects exist and fit the case is the register door's to refuse, with its
 * codes, in the transaction of the execution.
 */
export interface RegisterGroup {
  fields: CaseRegisterFields;
  /** "Lý do" of the entry; checked against the suspension catalogue by the door. */
  reasonCodes: string[] | null;
  accused: CaseAccusedInput[];
}
const REGISTER_KEYS = [
  'severity',
  'occurredOn',
  'assignedTeamId',
  'custodyOfficerId',
  'fileStatusId',
  'reasonCodes',
  'accused',
];
const ACCUSED_KEYS = [
  'fullName',
  'birthYear',
  'prosecutionDecisionNumber',
  'prosecutionDecisionDate',
  'stayDecisionNumber',
  'stayDecisionDate',
  'subjectId',
];
const MAX_REGISTER_LIST = 200;
function onlyKeys(value: JsonObject, allowed: string[], name: string) {
  if (Object.keys(value).some((key) => !allowed.includes(key)))
    throw new BadRequestException(`Unsupported ${name} field`);
}
function optionalText(value: unknown, name: string): string | null {
  return value === undefined || value === null ? null : nonblank(value, name);
}
function optionalDay(value: unknown): Date | null {
  return value === undefined || value === null ? null : civilDate(value);
}
function list(value: unknown, name: string): unknown[] {
  if (!Array.isArray(value) || value.length > MAX_REGISTER_LIST)
    throw new BadRequestException(`${name} list required`);
  return value;
}
export function registerGroup(value: unknown): RegisterGroup | null {
  if (value === undefined || value === null) return null;
  const group = object(value);
  onlyKeys(group, REGISTER_KEYS, 'register');
  const severity = group.severity ?? null;
  if (
    severity !== null &&
    !Object.values(CapDoToiPham).includes(severity as CapDoToiPham)
  )
    throw new BadRequestException('Known crime severity required');
  const accused = (
    group.accused === undefined || group.accused === null
      ? []
      : list(group.accused, 'Accused')
  ).map((raw) => {
    const person = object(raw);
    onlyKeys(person, ACCUSED_KEYS, 'accused');
    const birthYear = person.birthYear ?? null;
    if (birthYear !== null && !Number.isSafeInteger(birthYear))
      throw new BadRequestException('Whole birth year required');
    return {
      fullName: nonblank(person.fullName, 'Accused name'),
      birthYear: birthYear as number | null,
      prosecutionDecisionNumber: optionalText(
        person.prosecutionDecisionNumber,
        'Prosecution decision number',
      ),
      prosecutionDecisionDate: optionalDay(person.prosecutionDecisionDate),
      stayDecisionNumber: optionalText(
        person.stayDecisionNumber,
        'Stay decision number',
      ),
      stayDecisionDate: optionalDay(person.stayDecisionDate),
      subjectId: optionalText(person.subjectId, 'Subject'),
    };
  });
  return {
    fields: {
      severity: severity as CapDoToiPham | null,
      occurredOn: optionalDay(group.occurredOn),
      assignedTeamId: optionalText(group.assignedTeamId, 'Custody team'),
      custodyOfficerId: optionalText(group.custodyOfficerId, 'Custody officer'),
      fileStatusId: optionalText(group.fileStatusId, 'File status'),
    },
    reasonCodes:
      group.reasonCodes === undefined || group.reasonCodes === null
        ? null
        : list(group.reasonCodes, 'Reason').map((code) =>
            nonblank(code, 'Reason'),
          ),
    accused,
  };
}
function pathParts(path: unknown): string[] {
  if (
    typeof path !== 'string' ||
    !/^(case|payload)\.[A-Za-z0-9_.]+$/.test(path)
  )
    throw new BadRequestException('Unsupported fact path');
  const parts = path.split('.');
  if (
    parts.length > 12 ||
    parts.some(
      (p) => !p || ['__proto__', 'prototype', 'constructor'].includes(p),
    )
  )
    throw new BadRequestException('Unsafe fact path');
  return parts;
}
export function ownFact(facts: unknown, path: string): unknown {
  let value = facts;
  for (const part of pathParts(path)) {
    if (
      !value ||
      typeof value !== 'object' ||
      !Object.prototype.hasOwnProperty.call(value, part)
    )
      return undefined;
    const desc = Object.getOwnPropertyDescriptor(value, part);
    if (!desc || desc.get || desc.set) return undefined;
    value = desc.value;
  }
  return value;
}
export function validateCondition(value: unknown, depth = 0): void {
  if (depth > 12) throw new BadRequestException('Condition nesting too deep');
  const c = object(value),
    keys = Object.keys(c);
  const group =
    keys.length === 1 && (keys[0] === 'all' || keys[0] === 'any')
      ? keys[0]
      : null;
  if (group) {
    const nodes = c[group];
    if (!Array.isArray(nodes) || !nodes.length || nodes.length > 100)
      throw new BadRequestException('Nonempty condition group required');
    nodes.forEach((n) => validateCondition(n, depth + 1));
    return;
  }
  if (keys.some((k) => !['path', 'op', 'value'].includes(k)))
    throw new BadRequestException('Unsupported condition key');
  pathParts(c.path);
  if (!['eq', 'in', 'exists'].includes(String(c.op)))
    throw new BadRequestException('Unsupported condition operator');
  if (c.op === 'exists') {
    if (typeof c.value !== 'boolean')
      throw new BadRequestException('exists expects boolean');
  } else if (c.op === 'in') {
    if (
      !Array.isArray(c.value) ||
      !c.value.length ||
      c.value.length > 100 ||
      c.value.some(
        (v) =>
          v !== null && !['string', 'number', 'boolean'].includes(typeof v),
      )
    )
      throw new BadRequestException('in expects scalar array');
  } else if (
    c.value !== null &&
    !['string', 'number', 'boolean'].includes(typeof c.value)
  )
    throw new BadRequestException('eq expects scalar');
}
export function evaluateCondition(value: unknown, facts: unknown): boolean {
  validateCondition(value);
  const c = value as JsonObject;
  if (c.all)
    return (c.all as unknown[]).every((n) => evaluateCondition(n, facts));
  if (c.any)
    return (c.any as unknown[]).some((n) => evaluateCondition(n, facts));
  const actual = ownFact(facts, String(c.path));
  return c.op === 'exists'
    ? (actual !== undefined && actual !== null) === c.value
    : c.op === 'in'
      ? (c.value as unknown[]).includes(actual)
      : actual === c.value;
}
