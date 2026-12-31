import { ClipboardPen, UserCheck, Printer } from 'lucide-react';
import {
  createRowActionRegistry,
  type RowAction,
} from '@/features/_shared/row-actions/registry';
import { commonResourceActions } from '@/features/_shared/row-actions/commonResourceActions';
import { petitionResults } from '@/locales/petitionResults.vi';
import { mayDelete, mayReport, mayWrite, type PetitionRights } from './petitionRights';

/**
 * v0.65 PR3 — Petitions per-row actions registration.
 *
 * Mirrors legacy PetitionListPage.tsx:583-720 (commit 2cbdd90^):
 *   View, Edit, Phân công (canDispatch), Xóa.
 *
 * Deferred to PR3-bis (need dedicated modal scaffolding):
 *   - Archive (lưu trữ) action.
 *   - Convert-to-incident action (creates Incident from Petition).
 *   - Convert-to-case action (creates Case from Petition).
 *
 * See docs/audit/shell-parity-matrix.md Petitions section.
 */

export interface PetitionRowForActions {
  id: string;
  status: string;
  stt?: string;
  updatedAt?: string;
  assignedTeamId?: string | null;
  deletedAt?: string | null;
  /** The server's answer for THIS petition; absent = decided by the role's permission alone. */
  quyenGhi?: boolean;
  quyenXoa?: boolean;
  quyenNhapKetQua?: boolean;
}

const petitions = createRowActionRegistry<PetitionRowForActions>();

const inChungTu: RowAction<PetitionRowForActions> = {
  key: 'print',
  label: 'In chứng từ',
  icon: Printer,
  // INLINE chứ không nấp trong menu ⋮: in là việc cán bộ làm liên tục, mà từ danh sách hiện
  // giờ KHÔNG in được — phải mở hồ sơ ra mới có nút. Chôn vào menu là vẫn tốn hai lần bấm.
  position: 'inline',
  execute: (row, ctx) => ctx.printModal.open({ entity: 'petitions', entityId: row.id }),
  testid: 'btn-print',
};

/**
 * Report a result from the pinned column: the result column itself is past the edge of a 1366 px screen and of a phone
 * (BH-22). A quick button where reporting is all the person does with the petition; with Edit and Delete on the row too,
 * a line of the "⋮" menu, since the column is measured for five buttons (`cotThaoTac.ts`).
 */
const reportAction = (
  key: string,
  position: 'inline' | 'menu',
  onRow: (editable: boolean) => boolean,
): RowAction<PetitionRowForActions> => ({
  key,
  label: petitionResults.list.add,
  icon: ClipboardPen,
  position,
  visible: (row, ctx) => {
    const holdsEdit = ctx.perms.canEdit === true;
    return ctx.petitionResults !== undefined && mayReport(row, holdsEdit) && onRow(mayWrite(row, holdsEdit));
  },
  execute: (row, ctx) => ctx.petitionResults?.open(row.id),
  testid: 'btn-report',
});

const menuActions: RowAction<PetitionRowForActions>[] = [
  {
    key: 'assign',
    label: 'Phân công',
    icon: UserCheck,
    position: 'menu',
    visible: (_row, ctx) => ctx.perms.canDispatch === true,
    execute: (row, ctx) =>
      ctx.assignModal.open({
        resourceType: 'petitions',
        recordId: row.id,
        currentTeamId: row.assignedTeamId ?? null,
        currentUpdatedAt: row.updatedAt,
      }),
    testid: 'btn-assign',
  },
];

/** Editing and deleting are also a matter of the petition: a unit may do neither on one it was only given (BR-06). */
const ASKS: Readonly<Record<string, (petition: PetitionRights, held: boolean) => boolean>> = {
  edit: mayWrite,
  delete: mayDelete,
};

petitions.registerMany([
  ...commonResourceActions<PetitionRowForActions>({
    basePath: '/petitions',
    resourceType: 'petitions',
    canDelete: () => null,
  }).map((action): RowAction<PetitionRowForActions> => {
    const asks = ASKS[action.key];
    return asks ? { ...action, visible: (row, ctx) => asks(row, action.visible?.(row, ctx) ?? true) } : action;
  }
  ),
  inChungTu,
  reportAction('report', 'inline', (editable) => !editable),
  reportAction('report-more', 'menu', (editable) => editable),
  ...menuActions,
]);

export const petitionsRowActions = petitions;
