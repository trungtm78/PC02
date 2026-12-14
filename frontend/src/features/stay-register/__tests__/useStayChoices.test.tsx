import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { StayRegisterKind } from '@/shared/enums/generated';
import { useStayFilterChoices, useStayRegisterChoices } from '../useStayChoices';

/**
 * The units and officers of a register's pickers come from the register's own route, which its `read` is enough for
 * (BH-2, BH-19): the filter offers every unit and officer returned, the form only those a save would accept (BH-24).
 */
vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }));

const person = (id: string, firstName: string, isActive: boolean) => ({
  id,
  firstName,
  lastName: 'Lê Văn',
  username: id,
  isActive,
  teams: [{ teamId: 't9', teamName: 'Tổ không được đọc', isLeader: false, laDiaBan: false }],
});

const CHOICES = {
  canCreate: true,
  canEdit: true,
  units: [
    { id: 't1', name: 'Đội 1', writable: true },
    { id: 't2', name: 'Đội 2', writable: false },
  ],
  officers: [person('o1', 'An', true), person('o2', 'Khoá', false)],
};

function serve(choices: unknown) {
  vi.mocked(api.get).mockImplementation(async (url: string) =>
    url === '/stay-register/choices' ? { data: choices } : { data: [] },
  );
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

beforeEach(() => {
  vi.resetAllMocks();
  serve(CHOICES);
});

const values = (options: { value: string }[] | undefined) => options?.map((o) => o.value);

describe('the choices of a register', () => {
  it('splits what the filter offers from what the form offers', async () => {
    const { result } = renderHook(() => useStayRegisterChoices(StayRegisterKind.DISCONTINUATION), { wrapper });
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(api.get).toHaveBeenCalledWith('/stay-register/choices', { params: { register: 'DISCONTINUATION' } });
    expect(values(result.current.data?.units)).toEqual(['t1', 't2']);
    expect(values(result.current.data?.writableUnits)).toEqual(['t1']);
    expect(values(result.current.data?.officers)).toEqual(['o1', 'o2']);
    expect(values(result.current.data?.activeOfficers)).toEqual(['o1']);
  });

  it('the filter of the suspension register offers every unit and officer, locked accounts too', async () => {
    const { result } = renderHook(() => useStayFilterChoices(), { wrapper });
    await waitFor(() => expect(result.current.options.custodyOfficerId).toHaveLength(2));
    expect(api.get).toHaveBeenCalledWith('/stay-register/choices', { params: { register: 'SUSPENSION' } });
    expect(values(result.current.options.assignedTeamId)).toEqual(['t1', 't2']);
    expect(result.current.options.custodyOfficerId.map((o) => o.label)).toEqual(['Lê Văn An', 'Lê Văn Khoá']);
  });

  // A reader of their own entries only is given no unit: none is made up from the teams of the officers.
  it('a person given no unit is offered none', async () => {
    serve({ ...CHOICES, units: [] });
    const { result } = renderHook(() => useStayFilterChoices(), { wrapper });
    await waitFor(() => expect(result.current.options.custodyOfficerId).toHaveLength(2));
    expect(result.current.options.assignedTeamId).toEqual([]);
  });
});
