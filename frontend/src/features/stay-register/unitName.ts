import { stayRegister as L } from '@/locales/stayRegister.vi';
import type { StayTeamName } from './types';

/** A team that no longer works: anything but ACTIVE. A team the server did not say the status of is taken as working. */
export function isStoppedTeam(team: StayTeamName | null | undefined): boolean {
  return team?.status !== undefined && team.status !== 'ACTIVE';
}

/** The custody unit as a row or a form names it: the team's name, with "(đã ngừng)" when the team was stopped (E-05). */
export function unitName(team: StayTeamName | null | undefined): string | undefined {
  if (!team) return undefined;
  return isStoppedTeam(team) ? L.unitStopped(team.name) : team.name;
}
