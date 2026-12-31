import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AxiosError, AxiosHeaders } from 'axios';
import WardAssignmentFormPage from '../WardAssignmentFormPage';
import { wardAssignmentsApi, wardInvestigatorsApi } from '@/features/ward-assignments/api';
import { coFormDoDang } from '@/lib/cap-nhat/formDoDang';
import { diffSnapshots } from '@/features/ward-assignments/roundDiff';
import type { WardAssignmentDetail, WardCan, WardInvestigator } from '@/features/ward-assignments/types';
import { wardAssignments as L } from '@/locales/wardAssignments.vi';

vi.mock('@/features/ward-assignments/api', async (orig) => {
  const real = await orig<typeof import('@/features/ward-assignments/api')>();
  const fn = () => vi.fn();
  return {
    ...real,
    wardAssignmentsApi: {
      list: fn(), get: fn(), create: fn(), update: fn(), submit: fn(), withdraw: fn(), remove: fn(), archive: fn(), restore: fn(),
      returnIt: fn(), revokeReturn: fn(), approve: fn(), cancelApproval: fn(), followUp: fn(), extendDeadline: fn(), complete: fn(),
      reopen: fn(), updateContacts: fn(), returnReasons: fn(), followUpChoices: fn(), deletionImpact: fn(), removeWithData: fn(), unitChoices: fn(), addReturnReason: fn(), viewer: fn(), previousByCode: fn(),
    },
    wardInvestigatorsApi: { list: fn(), create: fn(), update: fn(), deactivate: fn(), reactivate: fn() },
  };
});
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(async () => ({ data: [] })) } }));
vi.mock('@/features/ward-assignments/api/docs', async (orig) => {
  const real = await orig<typeof import('@/features/ward-assignments/api/docs')>();
  return { ...real, saveDownloadedFile: vi.fn(), wardDocsApi: { listFiles: vi.fn(async () => []), slipDefaults: vi.fn(), issueSlip: vi.fn(), downloadSlip: vi.fn(), reissueSlip: vi.fn() } };
});
const who = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/stores/auth.store', () => ({ authStore: { getUser: () => who.user } }));

const api = vi.mocked(wardAssignmentsApi);
const invApi = vi.mocked(wardInvestigatorsApi);


const WARD_USER = {
  id: 'u-ward', email: 'w@x', role: 'OFFICER', firstName: 'G', lastName: 'Võ Thị', phone: '0900 000 001', teams: [{ teamId: 'tw', teamName: 'CAP Vườn Lài', isLeader: false }],
  primaryTeam: { teamId: 'tw', teamName: 'CAP Vườn Lài' }, isWardOfficer: true, wardTeam: { id: 'tw', name: 'CAP Vườn Lài', code: 'VL', ward: null },
};
const investigator: WardInvestigator = { id: 'i1', teamId: 'tw', fullName: 'Lê Văn C', rank: 'Thượng tá', position: 'Trưởng CAP', grade: null, isActive: true, updatedAt: '2026-11-01T00:00:00Z' };

const NO: WardCan = { edit: false, submit: false, withdraw: false, delete: false, review: false, archive: false, restore: false };

function detail(over: Partial<WardAssignmentDetail> = {}): WardAssignmentDetail {
  return {
    id: 'w1', code: '2026-00185', status: 'SUBMITTED', assignedTeamId: 'tw', assignedTeam: { id: 'tw', name: 'CAP Vườn Lài' }, caseType: 'INCIDENT', kind: 'NEW',
    crimeId: null, crime: null, crimeOther: 'Trộm cắp tài sản', summary: 'Mất xe máy', submissionCount: 1, submittedAt: '2026-11-13T03:00:00Z',
    resultDueOn: null, completedOn: null, archivedAt: null, updatedAt: '2026-11-13T03:00:00.000Z', enteredById: 'u-ward', enteredOnBehalf: false,
    previousAssignmentId: null, reassignReason: null, content: 'Nội dung', discoveredOn: null, place: 'Chợ Vườn Lài', subjectsUnknown: true,
    proposedInvestigatorId: 'i1', proposedInvestigator: investigator, entryOfficerName: 'Võ Thị G', entryOfficerPhone: null, unitNote: null,
    assignedInvestigatorId: null, assignedInvestigator: null, followUpUserId: null, followUpTeamId: null, pc02Note: null, receivedOn: null, resultText: null,
    createdAt: '2026-11-13T00:00:00Z', subjects: [],
    rounds: [{ id: 'r1', sequence: 1, submissionNo: 1, status: 'PENDING', submittedAt: '2026-11-13T03:00:00Z', submittedById: 'u-ward', snapshot: {}, withdrawnAt: null, withdrawnById: null, decisions: [] }],
    deadlineChanges: [], timeliness: null, viewerId: 'u-ward', can: NO,
    ...over,
  };
}

function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>;
}

function renderAt(path: string) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/ho-so-phan-cong" element={<Where />} />
          <Route path="/ho-so-phan-cong/new" element={<WardAssignmentFormPage mode="edit" />} />
          <Route path="/ho-so-phan-cong/:id" element={<><WardAssignmentFormPage key="view" mode="view" /><Where /></>} />
          <Route path="/ho-so-phan-cong/:id/edit" element={<><WardAssignmentFormPage key="edit" mode="edit" /><Where /></>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function axiosError(status: number, code: string, details: unknown[] = []) {
  const headers = new AxiosHeaders();
  return new AxiosError('x', 'ERR', { headers }, null, { status, statusText: '', headers, config: { headers }, data: { error: { code, details } } });
}

beforeEach(() => {
  vi.resetAllMocks();
  who.user = WARD_USER;
  invApi.list.mockResolvedValue([investigator]);
  api.returnReasons.mockResolvedValue([{ code: 'THIEU_TAI_LIEU', name: 'Thiếu tài liệu' }]);
  api.followUpChoices.mockResolvedValue({ teams: [{ id: 'd1', name: 'Đội 1' }], people: [{ id: 'u-rev', name: 'Đặng Văn K', unitIds: ['d1'] }] });
  api.list.mockResolvedValue({ data: [], total: 0 });
  // The module's own list: the ward units the server accepts a request for (no PC02 unit in it).
  api.unitChoices.mockResolvedValue([{ id: 'tw', name: 'CAP Vườn Lài' }, { id: 'tw2', name: 'CAX Bình Mỹ' }]);
});

const C = L.contacts;
const STAMP = '2026-11-13T03:00:00.000Z';
const CONTACTS = { wardChiefName: 'Trần Văn T', wardChiefPhone: '028 3838 1234', wardOfficerName: null, wardOfficerPhone: null };
const approved = (over: Partial<WardAssignmentDetail> = {}) =>
  detail({ status: 'APPROVED', ...CONTACTS, can: { ...NO, editContacts: true, contactsBlocked: false }, ...over });
const type = (testId: string, value: string) => fireEvent.change(screen.getByTestId(testId), { target: { value } });

describe('contacts in the form (draft, returned)', () => {
  it('has the block with the two people, optional, and sends the four values with the draft', async () => {
    api.create.mockResolvedValue(detail({ id: 'w9', status: 'DRAFT', code: null }));
    renderAt('/ho-so-phan-cong/new');
    const block = await screen.findByTestId('ward-contacts');
    expect(block).toHaveTextContent(C.title);
    expect(block).toHaveTextContent(C.chief);
    expect(block).toHaveTextContent(C.officer);
    type('ward-chief-name', ' Trần Văn T ');
    type('ward-chief-phone', '0903.123.456');
    fireEvent.click(screen.getByTestId('ward-save-draft'));
    await waitFor(() =>
      expect(api.create).toHaveBeenCalledWith(
        expect.objectContaining({ wardChiefName: 'Trần Văn T', wardChiefPhone: '0903.123.456', wardOfficerName: null, wardOfficerPhone: null }),
      ),
    );
  });

  it('a bad phone is said next to its field and nothing is sent', async () => {
    renderAt('/ho-so-phan-cong/new');
    await screen.findByTestId('ward-contacts');
    type('ward-officer-phone', '1234567');
    fireEvent.click(screen.getByTestId('ward-save-draft'));
    expect(await screen.findByTestId('ward-officer-phone-error')).toHaveTextContent(L.errors.WARD_PHONE_INVALID);
    expect(screen.getByTestId('ward-officer-phone')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByTestId('ward-chief-phone-error')).not.toBeInTheDocument();
    expect(api.create).not.toHaveBeenCalled();
  });

  it('a phone the server refuses is said next to its field', async () => {
    api.create.mockRejectedValue(axiosError(400, 'WARD_PHONE_INVALID', [{ field: 'wardChiefPhone' }]));
    renderAt('/ho-so-phan-cong/new');
    await screen.findByTestId('ward-contacts');
    type('ward-chief-phone', '0903123456');
    fireEvent.click(screen.getByTestId('ward-save-draft'));
    expect(await screen.findByTestId('ward-chief-phone-error')).toHaveTextContent(L.errors.WARD_PHONE_INVALID);
  });
});

describe('contacts on the detail', () => {
  it('shows them with a phone that can be called, and who changed which fields when', async () => {
    api.get.mockResolvedValue(
      approved({ contactsUpdatedAt: '2026-11-20T02:30:00Z', contactsUpdatedBy: { id: 'u-rev', firstName: 'K', lastName: 'Đặng Văn' }, contactsChangedFields: ['wardChiefPhone'] }),
    );
    renderAt('/ho-so-phan-cong/w1');
    const block = await screen.findByTestId('ward-contacts');
    expect(block).toHaveTextContent('Trần Văn T');
    expect(screen.getByRole('link', { name: '028 3838 1234' })).toHaveAttribute('href', 'tel:02838381234');
    const line = screen.getByTestId('ward-contacts-updated');
    expect(line).toHaveTextContent('Liên hệ cập nhật bởi Đặng Văn K lúc');
    expect(line).toHaveTextContent('20/11/2026');
    expect(line).toHaveTextContent(C.fields.wardChiefPhone);
  });

  it('a waiting request: the button is locked and says why', async () => {
    api.get.mockResolvedValue(detail({ ...CONTACTS, can: { ...NO, editContacts: false, contactsBlocked: true } }));
    renderAt('/ho-so-phan-cong/w1');
    expect(await screen.findByTestId('ward-contacts-update')).toBeDisabled();
    expect(screen.getByTestId('ward-contacts')).toHaveTextContent(C.blocked);
  });

  it('a result typed and not saved locks the button: the update would start the form again over it', async () => {
    api.get.mockResolvedValue(approved({ can: { ...NO, review: true, followUp: true, editContacts: true } }));
    renderAt('/ho-so-phan-cong/w1');
    fireEvent.change(await screen.findByTestId('ward-result-text'), { target: { value: 'Đang gõ' } });
    expect(screen.getByTestId('ward-contacts-update')).toBeDisabled();
    expect(screen.getByTestId('ward-contacts')).toHaveTextContent(C.saveFirst);
  });

  it('somebody who may not change them has no button', async () => {
    api.get.mockResolvedValue(approved({ can: NO }));
    renderAt('/ho-so-phan-cong/w1');
    await screen.findByTestId('ward-contacts');
    expect(screen.queryByTestId('ward-contacts-update')).not.toBeInTheDocument();
  });
});

describe('"Cập nhật liên hệ"', () => {
  const open = async () => {
    renderAt('/ho-so-phan-cong/w1');
    fireEvent.click(await screen.findByTestId('ward-contacts-update'));
    return screen.findByTestId('ward-contacts-dialog');
  };

  it('opens prefilled and sends the changed fields only, blank clearing one, with the stamp read', async () => {
    api.get.mockResolvedValue(approved());
    api.updateContacts.mockResolvedValue({});
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await open();
    expect(screen.getByTestId('ward-contacts-wardChiefName')).toHaveValue('Trần Văn T');
    type('ward-contacts-wardChiefPhone', '');
    type('ward-contacts-wardOfficerName', 'Lê Thị M');
    fireEvent.click(screen.getByTestId('ward-contacts-save'));
    await waitFor(() => expect(api.updateContacts).toHaveBeenCalledWith('w1', { wardChiefPhone: null, wardOfficerName: 'Lê Thị M' }, STAMP));
    await waitFor(() => expect(screen.queryByTestId('ward-contacts-dialog')).not.toBeInTheDocument());
    // Said where the person pressed: in the block of the contacts.
    expect(within(screen.getByTestId('ward-contacts')).getByTestId('ward-banner')).toHaveTextContent(C.saved);
    ask.mockRestore();
  });

  it('BH-30: clearing stored values asks first, naming them; answered no, nothing is sent and the dialog stays', async () => {
    api.get.mockResolvedValue(approved());
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await open();
    type('ward-contacts-wardChiefName', '');
    type('ward-contacts-wardChiefPhone', ' ');
    fireEvent.click(screen.getByTestId('ward-contacts-save'));
    expect(ask).toHaveBeenCalledWith(C.clearConfirm(`${C.fields.wardChiefName}, ${C.fields.wardChiefPhone}`));
    expect(api.updateContacts).not.toHaveBeenCalled();
    expect(screen.getByTestId('ward-contacts-dialog')).toBeInTheDocument();
    // A value replaced, or a blank field left blank, is not a clearing.
    ask.mockClear();
    api.updateContacts.mockResolvedValue({});
    type('ward-contacts-wardChiefName', 'Trần Văn T');
    type('ward-contacts-wardChiefPhone', '0900 000 123');
    type('ward-contacts-wardOfficerName', ' ');
    fireEvent.click(screen.getByTestId('ward-contacts-save'));
    await waitFor(() => expect(api.updateContacts).toHaveBeenCalledWith('w1', { wardChiefPhone: '0900 000 123' }, STAMP));
    expect(ask).not.toHaveBeenCalled();
    ask.mockRestore();
  });

  it('a bad phone is said next to its field, nothing sent', async () => {
    api.get.mockResolvedValue(approved());
    await open();
    type('ward-contacts-wardOfficerPhone', 'abc');
    fireEvent.click(screen.getByTestId('ward-contacts-save'));
    expect(await screen.findByTestId('ward-contacts-wardOfficerPhone-error')).toHaveTextContent(L.errors.WARD_PHONE_INVALID);
    expect(api.updateContacts).not.toHaveBeenCalled();
  });

  it('a conflict keeps what was typed; "Tải lại" takes the newer values of the fields not typed in', async () => {
    api.get.mockResolvedValueOnce(approved());
    api.get.mockResolvedValue(approved({ updatedAt: '2026-11-21T00:00:00.000Z', wardChiefName: 'Người Khác', wardOfficerName: 'Do người khác ghi' }));
    api.updateContacts.mockRejectedValueOnce(axiosError(409, 'WARD_ASSIGNMENT_CHANGED')).mockResolvedValue({});
    await open();
    type('ward-contacts-wardChiefName', 'Chữ tôi gõ');
    fireEvent.click(screen.getByTestId('ward-contacts-save'));
    fireEvent.click(await screen.findByTestId('ward-contacts-reload'));
    await waitFor(() => expect(screen.getByTestId('ward-contacts-wardOfficerName')).toHaveValue('Do người khác ghi'));
    expect(screen.getByTestId('ward-contacts-wardChiefName')).toHaveValue('Chữ tôi gõ');
    // The newer value of a field typed in is said, not silently overwritten.
    expect(screen.getByTestId('ward-contacts-dialog')).toHaveTextContent(C.current('Người Khác'));
    fireEvent.click(screen.getByTestId('ward-contacts-save'));
    await waitFor(() => expect(api.updateContacts).toHaveBeenLastCalledWith('w1', { wardChiefName: 'Chữ tôi gõ' }, '2026-11-21T00:00:00.000Z'));
  });

  it('a pasted non-breaking space is accepted and sent as an ordinary space', async () => {
    api.get.mockResolvedValue(approved());
    api.updateContacts.mockResolvedValue({});
    await open();
    type('ward-contacts-wardOfficerPhone', '0903\u00a0123\u00a0456');
    fireEvent.click(screen.getByTestId('ward-contacts-save'));
    await waitFor(() => expect(api.updateContacts).toHaveBeenCalledWith('w1', { wardOfficerPhone: '0903 123 456' }, STAMP));
  });

  it('what is typed counts as unsaved work of the page until taken back or the dialog closes', async () => {
    api.get.mockResolvedValue(approved());
    await open();
    expect(coFormDoDang()).toBe(false);
    type('ward-contacts-wardChiefName', 'Đang gõ');
    expect(coFormDoDang()).toBe(true);
    type('ward-contacts-wardChiefName', 'Trần Văn T');
    expect(coFormDoDang()).toBe(false);
  });

  it('closing with typed text asks first; with nothing typed it does not', async () => {
    api.get.mockResolvedValue(approved());
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await open();
    type('ward-contacts-wardChiefName', 'Đang gõ');
    fireEvent.click(screen.getByTestId('ward-contacts-cancel'));
    expect(ask).toHaveBeenCalledWith(C.discard);
    expect(screen.getByTestId('ward-contacts-wardChiefName')).toHaveValue('Đang gõ');
    ask.mockClear();
    type('ward-contacts-wardChiefName', 'Trần Văn T');
    fireEvent.click(screen.getByTestId('ward-contacts-cancel'));
    expect(ask).not.toHaveBeenCalled();
    expect(screen.queryByTestId('ward-contacts-dialog')).not.toBeInTheDocument();
    ask.mockRestore();
  });
});

describe('contacts in the history of the rounds', () => {
  it('are compared between submissions', () => {
    const changed = diffSnapshots({ summary: 'x' }, { summary: 'x', wardChiefName: 'A', wardOfficerPhone: '0903123456' });
    expect(changed.map((c) => c.field)).toEqual(['wardChiefName', 'wardOfficerPhone']);
  });
});
