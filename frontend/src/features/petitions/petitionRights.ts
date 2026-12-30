/**
 * What the person may do with ONE petition, as the server answered it on that petition. A server that does not send the
 * flags yet leaves the decision to the permission of the role, as before.
 */
export interface PetitionRights {
  quyenGhi?: boolean;
  quyenNhapKetQua?: boolean;
}

/** Edit, delete, convert: the permission of the role AND this petition. */
export const mayWrite = (petition: PetitionRights, held: boolean): boolean => held && petition.quyenGhi !== false;

/** Report a result: the server's own answer, which covers both an editor and a unit that only reports. */
export const mayReport = (petition: PetitionRights, holdsEdit: boolean): boolean =>
  petition.quyenNhapKetQua ?? mayWrite(petition, holdsEdit);
