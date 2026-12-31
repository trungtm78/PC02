import {
  Injectable,
  OnApplicationBootstrap,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { DataScope } from '../auth/services/unit-scope.service';
import {
  RECORD_SUBJECTS,
  SCOPED_ACTIONS,
  type PreciseScope,
  type PreciseScopes,
  type RecordSubject,
  type ScopedAction,
  type SubjectScopes,
} from '../common/utils/precise-scope';
import { AuthzService, type AuthzSnapshot } from './authz.service';
import { enforcement, setEnforcement, type Enforcement } from './enforcement';
import { recordScope } from './engine/scope';
import type { RecordScope } from './engine/types';

/** The permission that decides how far a person SEES records of a subject, and the one for CHANGING them. */
const READ = (subject: RecordSubject) => `read:${subject}`;
const WRITE = (subject: RecordSubject) => `edit:${subject}`;
/** The marker of the shared desk at PC02 (`PreciseScopes.wardIntake`). An administrator has no scope, so never carries it. */
const WARD_INTAKE = 'intake:WardAssignment';
/** The scoped actions of a subject (`SCOPED_ACTIONS`); deleting has a reach of its own. */
const actionsOf = (subject: RecordSubject): readonly ScopedAction[] =>
  (SCOPED_ACTIONS as Partial<Record<RecordSubject, readonly ScopedAction[]>>)[
    subject
  ] ?? [];

const toPrecise = (scope: RecordScope): PreciseScope =>
  scope.all
    ? {
        all: true,
        own: false,
        exactTeamIds: [],
        createdTeamIds: [],
        tree: null,
      }
    : {
        all: false,
        own: scope.own,
        exactTeamIds: [...scope.exactTeamIds],
        createdTeamIds: [...scope.createdTeamIds],
        ...(scope.everyUnit && { everyUnit: true as const }),
        ...(scope.rootTeamIds && { rootTeamIds: [...scope.rootTeamIds] }),
        ...(scope.heldUserIds && { heldUserIds: [...scope.heldUserIds] }),
        tree: scope.tree ? { ...scope.tree } : null,
      };

const teamsOf = (scope: PreciseScope): string[] => [
  ...new Set([...scope.exactTeamIds, ...(scope.tree?.teamIds ?? [])]),
];

/**
 * The record scope and the permission keys of a person as permissions by team give them. Answers ONLY when the mode
 * of the configuration in memory is ENFORCE; otherwise `undefined`, and the callers keep resolving from the role and
 * the teams as before.
 *
 * Nothing here reads the database: it works on the snapshot `AuthzService` keeps in memory. The mode is the
 * snapshot's own, so a scope is never computed from one moment's mode and another moment's configuration.
 *
 * Reaching records for changing follows the "edit" permission of the subject: restoring and assigning
 * reach as far as editing does (each can still be switched off on its own by its permission). A scoped action of a
 * subject (`SCOPED_ACTIONS`: reviewing a ward unit's request, restoring the record of a stay register entry...) reaches
 * as far as its OWN permission does: it is
 * measured like a change (data access grants count only when they allow changing), and never borrowed from `edit`.
 */
@Injectable()
export class AuthzScopeService
  implements Enforcement, OnApplicationBootstrap, OnModuleDestroy
{
  /** What was registered before this one took over; put back when this one's application closes. */
  private previous: Enforcement | null = null;
  private registered = false;

  constructor(private readonly authz: AuthzService) {}

  /**
   * Becomes the enforcement of the process when its APPLICATION starts, not when it is constructed: a module that is
   * merely compiled (a test, a tool) has loaded nothing and must not take over from a running application.
   */
  onApplicationBootstrap(): void {
    this.previous = enforcement();
    setEnforcement(this);
    this.registered = true;
  }

  onModuleDestroy(): void {
    if (!this.registered) return;
    this.registered = false;
    if (enforcement() === this) setEnforcement(this.previous);
    this.previous = null;
  }

  /**
   * The snapshot to answer from, or null when nothing is enforced. When it cannot be told whether anything is
   * enforced, or the configuration is too old to trust, the request is REFUSED: answering "not enforced" would hand
   * back whatever the role holds, exactly when the configuration may have taken it away.
   */
  private enforced(now: Date): AuthzSnapshot | null {
    const state = this.authz.state(now.getTime());
    if (state === 'OFF') return null;
    if (state === 'UNAVAILABLE')
      throw new ServiceUnavailableException({ code: 'AUTHZ_UNAVAILABLE' });
    return this.authz.cached();
  }

  /** The person's answer; somebody the configuration in memory does not know yet triggers a refresh for next time. */
  private effectiveOf(snapshot: AuthzSnapshot, userId: string, now: Date) {
    if (!snapshot.users.has(userId)) void this.authz.refresh();
    return this.authz.effectiveIn(snapshot, userId, now);
  }

  scopeOf(
    userId: string,
    now: Date = new Date(),
  ): DataScope | null | undefined {
    const snapshot = this.enforced(now);
    if (!snapshot) return undefined;
    const effective = this.effectiveOf(snapshot, userId, now);
    if (effective.admin) return null;

    const subjects = {} as PreciseScopes['subjects'];
    for (const subject of RECORD_SUBJECTS) {
      const entry: SubjectScopes = {
        read: toPrecise(
          recordScope(snapshot.org, effective, READ(subject), 'read'),
        ),
        write: toPrecise(
          recordScope(snapshot.org, effective, WRITE(subject), 'write'),
        ),
      };
      const actions = actionsOf(subject);
      if (actions.length > 0) {
        entry.actions = Object.fromEntries(
          actions.map((action) => [
            action,
            toPrecise(
              recordScope(
                snapshot.org,
                effective,
                `${action}:${subject}`,
                'write',
              ),
            ),
          ]),
        );
      }
      subjects[subject] = entry;
    }
    const cases = subjects.Case;
    return {
      // A summary measured on cases, for nobody to decide by: the record helpers read `precise`.
      teamIds: teamsOf(cases.read),
      userIds: [...new Set([userId, ...(cases.read.tree?.userIds ?? [])])],
      writableTeamIds: teamsOf(cases.write),
      writableUserIds: [
        ...new Set([userId, ...(cases.write.tree?.userIds ?? [])]),
      ],
      canDispatch: effective.canDispatch,
      isWardOfficer: effective.wardTeamId !== null,
      wardTeamId: effective.wardTeamId,
      precise: {
        userId,
        subjects,
        ...(effective.grants.has(WARD_INTAKE)
          ? { wardIntake: true as const }
          : {}),
        ...(effective.grants.has(WARD_INTAKE) &&
        [...effective.grants.keys()].every((permission) =>
          permission.endsWith(':WardAssignment'),
        )
          ? { sharedAccount: true as const }
          : {}),
      },
    };
  }

  holdersOf(
    permission: string,
    now: Date = new Date(),
  ): readonly string[] | undefined {
    const snapshot = this.enforced(now);
    if (!snapshot) return undefined;
    const holders: string[] = [];
    for (const userId of snapshot.users.keys()) {
      if (this.authz.effectiveIn(snapshot, userId, now).grants.has(permission))
        holders.push(userId);
    }
    return holders;
  }

  unconditionalKeysOf(
    userId: string,
    now: Date = new Date(),
  ): readonly string[] | undefined {
    const snapshot = this.enforced(now);
    if (!snapshot) return undefined;
    const effective = this.effectiveOf(snapshot, userId, now);
    return effective.keys.filter((key) => !effective.conditional.includes(key));
  }

  /** What a person holds, or nothing when the configuration does not know them (switched off, removed). */
  keysOrNone(
    userId: string,
    now: Date = new Date(),
  ): readonly string[] | undefined {
    const snapshot = this.enforced(now);
    if (!snapshot) return undefined;
    return snapshot.users.has(userId)
      ? this.authz.effectiveIn(snapshot, userId, now).keys
      : [];
  }

  keysOf(
    userId: string,
    now: Date = new Date(),
  ): readonly string[] | undefined {
    const snapshot = this.enforced(now);
    if (!snapshot) return undefined;
    return this.effectiveOf(snapshot, userId, now).keys;
  }
}
