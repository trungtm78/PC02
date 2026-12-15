import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { RegisterFieldGroup } from '../components/RegisterFieldGroup';
import { cleanRegisterGroup, hasRegisterGroup, type RegisterGroupValue } from '../components/registerGroup';

/**
 * The register's own cells on the form of a legal action (AC-24, AC-27, AC-98): which cells each action carries, every
 * choice cell a type-to-search box, the accused CHOSEN from the subjects of the case, and what is finally sent (no blank
 * text, no accused without a person).
 */
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

// The type-to-search boxes scroll their highlighted row into view; jsdom has no such method.
Element.prototype.scrollIntoView = vi.fn();

const SUBJECTS = [
  { id: 'sub-1', fullName: 'Nguyen Van A', dateOfBirth: '1985-04-02T00:00:00.000Z', type: 'SUSPECT' },
  { id: 'sub-2', fullName: 'Tran Thi B', dateOfBirth: '1990-01-01T00:00:00.000Z', type: 'SUSPECT' },
  { id: 'sub-3', fullName: 'Le Van Victim', dateOfBirth: null, type: 'VICTIM' },
];

let previousHint: unknown = { previousManualLimitation: null };
let caseRecord: unknown = {};

beforeEach(() => {
  previousHint = { previousManualLimitation: null };
  caseRecord = {};
  vi.mocked(api.get).mockReset();
  vi.mocked(api.get).mockImplementation(async (url: string) => {
    if (url.includes('/subjects')) return { data: { data: SUBJECTS } };
    if (url === '/cases/case-1') return { data: { data: caseRecord } };
    if (url.startsWith('/stay-register/choices'))
      return {
        data: {
          units: [{ id: 'team-1', name: 'Team One', writable: true }],
          officers: [{ id: 'off-1', firstName: 'One', lastName: 'Officer', isActive: true, teams: [] }],
        },
      };
    if (url === '/stay-register/limitation/previous-manual') return { data: previousHint };
    return { data: [] };
  });
});

function Harness({
  actionCode,
  onValue,
  prefill,
  start = {},
}: {
  actionCode: string;
  onValue: (value: RegisterGroupValue) => void;
  prefill?: boolean;
  start?: RegisterGroupValue;
}) {
  const [value, setValue] = useState<RegisterGroupValue>(start);
  return (
    <RegisterFieldGroup
      prefill={prefill}
      caseId="case-1"
      actionCode={actionCode}
      value={value}
      onChange={(next) => {
        setValue(next);
        onValue(next);
      }}
    />
  );
}

function renderGroup(actionCode = 'SUSPEND_INITIAL', over: { prefill?: boolean; start?: RegisterGroupValue } = {}) {
  const onValue = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Harness actionCode={actionCode} onValue={onValue} {...over} />
    </QueryClientProvider>,
  );
  return onValue;
}

describe('hasRegisterGroup', () => {
  it.each([
    'SUSPEND_INITIAL',
    'SUSPEND_RESTORED',
    'SUSPEND_REINVESTIGATION',
    'DISCONTINUE_INITIAL',
    'DISCONTINUE_RESTORED',
    'DISCONTINUE_REINVESTIGATION',
    'DISCONTINUE_SUSPENDED',
    'DISCONTINUE_EXPIRED',
  ])('%s carries the group', (code) => expect(hasRegisterGroup(code)).toBe(true));

  it.each(['REVIEW_EXPIRY', 'RESTORE_SUSPENDED', 'SPLIT_CASE', ''])('%s does not', (code) =>
    expect(hasRegisterGroup(code)).toBe(false),
  );
});

describe('RegisterFieldGroup', () => {
  // J-05 step 1: what the register would take from the case when the cell is left blank is filled in and shown.
  it.each(['SUSPEND_INITIAL', 'DISCONTINUE_EXPIRED'])(
    '%s: fills the custody unit and officer from the case on a new form',
    async (code) => {
      caseRecord = { assignedTeamId: 'team-1', investigatorId: 'off-1' };
      const onValue = renderGroup(code, { prefill: true });
      await waitFor(() =>
        expect(onValue).toHaveBeenLastCalledWith({ assignedTeamId: 'team-1', custodyOfficerId: 'off-1' }),
      );
      expect(screen.getByTestId('register-team')).toHaveTextContent('Team One');
      expect(screen.getByTestId('register-officer')).toHaveTextContent('Officer One');
    },
  );

  it('leaves a cell the person chose or emptied, and fills none that the pickers do not offer', async () => {
    caseRecord = { assignedTeamId: 'team-9', investigatorId: 'off-1' };
    const onValue = renderGroup('SUSPEND_INITIAL', { prefill: true, start: { custodyOfficerId: '' } });
    await screen.findByTestId('register-team');
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/cases/case-1'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(onValue).not.toHaveBeenCalled();
  });

  it('fills nothing into a form that is not a new one', async () => {
    caseRecord = { assignedTeamId: 'team-1', investigatorId: 'off-1' };
    const onValue = renderGroup('SUSPEND_INITIAL');
    await screen.findByTestId('register-team');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(onValue).not.toHaveBeenCalled();
  });

  it('shows classification, day, custody, file status and reasons for a suspension', async () => {
    renderGroup('SUSPEND_INITIAL');
    expect(await screen.findByTestId('register-group')).toBeInTheDocument();
    expect(screen.getByTestId('register-severity')).toBeInTheDocument();
    expect(screen.getByTestId('register-occurred-on')).toBeInTheDocument();
    expect(screen.getByTestId('register-team')).toBeInTheDocument();
    expect(screen.getByTestId('register-officer')).toBeInTheDocument();
    expect(screen.getByTestId('register-file-status')).toBeInTheDocument();
    expect(screen.getByTestId('register-reasons')).toBeInTheDocument();
  });

  it('shows no reasons for a discontinuation (its ground is chosen in its own box of the form)', async () => {
    renderGroup('DISCONTINUE_SUSPENDED');
    expect(await screen.findByTestId('register-severity')).toBeInTheDocument();
    expect(screen.queryByTestId('register-reasons')).toBeNull();
  });

  it('shows neither classification nor day for the expiry, which the server refuses to take', async () => {
    renderGroup('DISCONTINUE_EXPIRED');
    expect(await screen.findByTestId('register-team')).toBeInTheDocument();
    expect(screen.queryByTestId('register-severity')).toBeNull();
    expect(screen.queryByTestId('register-occurred-on')).toBeNull();
  });

  it('draws nothing for an action that has no group', () => {
    renderGroup('REVIEW_EXPIRY');
    expect(screen.queryByTestId('register-group')).toBeNull();
  });

  it('chooses the custody unit from the type-to-search box', async () => {
    const onValue = renderGroup();
    await userEvent.click(await screen.findByTestId('register-team-trigger'));
    await userEvent.click(await screen.findByTestId('register-team-option-team-1'));
    expect(onValue).toHaveBeenLastCalledWith(expect.objectContaining({ assignedTeamId: 'team-1' }));
  });

  it('offers the accused of the case only, each chosen and never typed, and fills the name and birth year', async () => {
    const onValue = renderGroup();
    await userEvent.click(await screen.findByTestId('register-accused-add'));
    await userEvent.click(await screen.findByTestId('register-accused-0-subject-trigger'));
    expect(await screen.findByTestId('register-accused-0-subject-option-sub-1')).toBeInTheDocument();
    expect(screen.getByTestId('register-accused-0-subject-option-sub-2')).toBeInTheDocument();
    // A victim is not an accused.
    expect(screen.queryByTestId('register-accused-0-subject-option-sub-3')).toBeNull();
    await userEvent.click(screen.getByTestId('register-accused-0-subject-option-sub-1'));
    expect(onValue).toHaveBeenLastCalledWith({
      accused: [{ subjectId: 'sub-1', fullName: 'Nguyen Van A', birthYear: 1985 }],
    });
  });

  it('does not offer a subject twice: a second row sees only the one left', async () => {
    renderGroup();
    await userEvent.click(await screen.findByTestId('register-accused-add'));
    await userEvent.click(await screen.findByTestId('register-accused-0-subject-trigger'));
    await userEvent.click(await screen.findByTestId('register-accused-0-subject-option-sub-1'));
    await userEvent.click(screen.getByTestId('register-accused-add'));
    await userEvent.click(await screen.findByTestId('register-accused-1-subject-trigger'));
    expect(await screen.findByTestId('register-accused-1-subject-option-sub-2')).toBeInTheDocument();
    expect(screen.queryByTestId('register-accused-1-subject-option-sub-1')).toBeNull();
  });

  it('removes a row of accused', async () => {
    const onValue = renderGroup();
    await userEvent.click(await screen.findByTestId('register-accused-add'));
    await userEvent.click(screen.getByTestId('register-accused-0-remove'));
    await waitFor(() => expect(onValue).toHaveBeenLastCalledWith({ accused: [] }));
    expect(screen.queryByTestId('register-accused-0')).toBeNull();
  });

  it('types the decision numbers and days of an accused', async () => {
    const onValue = renderGroup();
    await userEvent.click(await screen.findByTestId('register-accused-add'));
    await userEvent.type(screen.getByTestId('register-accused-0-prosecution-number'), 'KT-9');
    expect(onValue).toHaveBeenLastCalledWith({ accused: [{ prosecutionDecisionNumber: 'KT-9' }] });
  });

  it('tells the person when the subjects of the case cannot be read', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url.includes('/subjects')) throw new Error('boom');
      return { data: [] };
    });
    renderGroup();
    expect(await screen.findByText(/./, { selector: '[role="alert"]' })).toBeInTheDocument();
  });
});

describe('cleanRegisterGroup', () => {
  it('sends nothing for nothing', () => {
    expect(cleanRegisterGroup(undefined)).toBeUndefined();
    expect(cleanRegisterGroup({})).toBeUndefined();
    expect(cleanRegisterGroup({ severity: '  ', reasonCodes: [], accused: [] })).toBeUndefined();
  });

  it('drops blank text and keeps the rest', () => {
    expect(cleanRegisterGroup({ severity: 'NGHIEM_TRONG', occurredOn: '', assignedTeamId: ' t1 ' })).toEqual({
      severity: 'NGHIEM_TRONG',
      assignedTeamId: 't1',
    });
  });

  it('drops an accused with no person chosen and the blank cells of one with', () => {
    expect(
      cleanRegisterGroup({
        accused: [
          { prosecutionDecisionNumber: 'KT-1' },
          { subjectId: 's1', fullName: 'A', birthYear: 1980, stayDecisionNumber: ' ', stayDecisionDate: '2026-01-02' },
        ],
      }),
    ).toEqual({
      accused: [{ subjectId: 's1', fullName: 'A', birthYear: 1980, stayDecisionDate: '2026-01-02' }],
    });
  });

  it('keeps the reasons chosen', () => {
    expect(cleanRegisterGroup({ reasonCodes: ['X'] })).toEqual({ reasonCodes: ['X'] });
  });
});

describe('RegisterFieldGroup: the limitation set by hand the time before is only suggested (AC-123)', () => {
  const BY_HAND = {
    previousManualLimitation: {
      entryId: 'e-1',
      code: 'TDC-2025-00001',
      endsOn: null,
      mode: 'NOT_APPLICABLE',
      reason: 'Hồ sơ đặc biệt',
    },
  };

  it('a suspension action says it for the case, and puts nothing in any cell', async () => {
    previousHint = BY_HAND;
    const onValue = renderGroup('SUSPEND_RESTORED');
    expect(await screen.findByTestId('previous-manual-limitation')).toHaveTextContent(
      'Lần trước đã đặt "Không áp dụng thời hiệu", lý do Hồ sơ đặc biệt.',
    );
    expect(api.get).toHaveBeenCalledWith('/stay-register/limitation/previous-manual', {
      params: { register: 'SUSPENSION', caseId: 'case-1' },
    });
    expect(onValue).not.toHaveBeenCalled();
  });

  it('says nothing when the time before was not set by hand', async () => {
    renderGroup('SUSPEND_INITIAL');
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/stay-register/limitation/previous-manual', expect.anything()));
    expect(screen.queryByTestId('previous-manual-limitation')).toBeNull();
  });

  it('a discontinuation action has no such hint and does not ask', async () => {
    previousHint = BY_HAND;
    renderGroup('DISCONTINUE_INITIAL');
    await screen.findByTestId('register-group');
    expect(api.get).not.toHaveBeenCalledWith('/stay-register/limitation/previous-manual', expect.anything());
    expect(screen.queryByTestId('previous-manual-limitation')).toBeNull();
  });
});

describe('RegisterFieldGroup: the limitation day is shown before saving (AC-15)', () => {
  const COMPUTED = {
    status: 'COMPUTED',
    endsOn: '2030-05-05',
    mode: 'BY_OCCURRENCE',
    explanation: { anchor: 'OCCURRED_ON', anchorOn: '2020-05-05', years: 10, severity: 'NGHIEM_TRONG' },
    missing: [],
  };
  /** `receiveDate` is midnight in Viet Nam of 10/01/2026. */
  const holds = (record: Record<string, unknown>) => {
    const answer = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url: string, ...rest) => {
      if (url === '/cases/case-1') return { data: { success: true, data: { id: 'case-1', ...record } } };
      return answer(url, ...rest);
    });
  };

  beforeEach(() => {
    vi.mocked(api.post).mockReset();
    vi.mocked(api.post).mockResolvedValue({ data: COMPUTED });
  });

  it('asks with the cells typed and the day the case was received, and shows the day', async () => {
    holds({ capDoToiPham: null, ngayXayRa: null, receiveDate: '2026-01-09T17:00:00.000Z' });
    renderGroup('SUSPEND_INITIAL');
    await userEvent.click(await screen.findByTestId('register-severity-trigger'));
    await userEvent.click(await screen.findByTestId('register-severity-option-NGHIEM_TRONG'));
    await userEvent.type(screen.getByTestId('register-occurred-on'), '2020-05-05');
    await waitFor(() => expect(screen.getByTestId('limitation-date')).toHaveTextContent('05/05/2030'));
    expect(api.post).toHaveBeenLastCalledWith('/stay-register/limitation/preview', {
      severity: 'NGHIEM_TRONG',
      occurredOn: '2020-05-05',
      receivedOn: '2026-01-10',
    });
  });

  it('a cell left empty counts what the case already holds, as the server does', async () => {
    holds({ capDoToiPham: 'IT_NGHIEM_TRONG', ngayXayRa: '2021-03-01T00:00:00.000Z', receiveDate: null });
    renderGroup('DISCONTINUE_INITIAL');
    await waitFor(() =>
      expect(api.post).toHaveBeenLastCalledWith('/stay-register/limitation/preview', {
        severity: 'IT_NGHIEM_TRONG',
        occurredOn: '2021-03-01',
        receivedOn: null,
      }),
    );
  });

  it('says so, and computes nothing, when the case cannot be read', async () => {
    const answer = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url: string, ...rest) => {
      if (url === '/cases/case-1') throw new Error('boom');
      return answer(url, ...rest);
    });
    renderGroup('SUSPEND_INITIAL');
    expect(await screen.findByTestId('register-limitation-failed')).toHaveAttribute('role', 'alert');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('an action that takes no classification shows no limitation day', async () => {
    renderGroup('DISCONTINUE_EXPIRED');
    await screen.findByTestId('register-team');
    expect(screen.queryByTestId('limitation-preview')).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
    expect(api.get).not.toHaveBeenCalledWith('/cases/case-1');
  });
});
