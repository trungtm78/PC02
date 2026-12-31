import type { Petition, Prisma } from '@prisma/client';
import { boDauTimKiem } from '../common/tim-kiem/bo-dau';

/**
 * What a petition hands to the incident or the case it becomes: the person, the offence, the dates, the content and
 * the document it came with, wherever the target has a field for it. Who works on the petition, its deadline, its
 * reports and its duplicate review are its own and stay behind. A cell the petition does not have is left out, so the
 * target keeps its own default.
 */
const filled = <T extends object>(values: T): Partial<T> =>
  Object.fromEntries(
    Object.entries(values).filter(
      ([, value]) =>
        value !== null &&
        value !== undefined &&
        (typeof value !== 'string' || value.trim() !== ''),
    ),
  ) as Partial<T>;

/** The same column on all three records. */
const shared = (petition: Petition) => ({
  crimeChinhId: petition.crimeChinhId,
  toiDanhBanDau: petition.toiDanhBanDau,
  loaiThongTin: petition.loaiThongTin,
  ngayXayRa: petition.ngayXayRa,
  phanLoaiToiPhamLinhVuc: petition.phanLoaiToiPhamLinhVuc,
  soPhieuChuyen: petition.soPhieuChuyen,
  ngayPhieuChuyen: petition.ngayPhieuChuyen,
  doVatTaiLieuKemTheo: petition.attachmentsNote,
  ngayVietDon: petition.petitionDate,
  ngayVietDonEdtf: petition.ngayVietDonEdtf,
  ngayVietDonChu: petition.ngayVietDonChu,
  phanLoaiNguonTinBanDau: petition.phanLoaiNguonTin,
  ngayCapCccd: petition.senderIdIssueDate,
  noiCapCccd: petition.senderIdIssuePlace,
  nhanXet: petition.nhanThay,
  // An empty date takes the record out of every list filtered by period.
  ngayDeXuat: petition.ngayDeXuat ?? petition.receivedDate,
});

const contentOf = (petition: Petition) =>
  petition.detailContent?.trim() ? petition.detailContent : petition.summary;

/** The columns of the incident form ("Vụ việc"), under the names the shared layout gives them there. */
export function incidentFromPetition(
  petition: Petition,
): Partial<Prisma.IncidentUncheckedCreateInput> {
  return filled({
    ...shared(petition),
    description: contentOf(petition),
    benVu: petition.senderName,
    sdtNguoiToGiac: petition.senderPhone,
    diaChiNguoiToGiac: petition.senderAddress,
    cmndNguoiToGiac: petition.senderIdNumber,
    sinhNamNguoiToGiac: petition.senderBirthYear,
    doiTuongCaNhan: petition.suspectedPerson,
    diaChiXayRa: petition.noiXayRa,
    chuyenTuDonVi: petition.nguonDon,
    ngayTiepNhanNguonTin:
      petition.ngayTiepNhanNguonTin ?? petition.receivedDate,
    ...(petition.laCongNgheCao && { laCongNgheCaoVV: true }),
  });
}

/**
 * The columns of the case form ("Vụ án"). The crime chosen on the petition goes along only while the crime typed in
 * the dialog is still that one: the case must not name two.
 */
export function caseFromPetition(
  petition: Petition,
  dialog: {
    suspect?: string;
    crime: string;
    crimeOfPetition?: string | null;
  },
): Partial<Prisma.CaseUncheckedCreateInput> {
  const sameCrime =
    !!dialog.crimeOfPetition &&
    boDauTimKiem(dialog.crimeOfPetition) === boDauTimKiem(dialog.crime);
  return filled({
    ...shared(petition),
    crimeChinhId: sameCrime ? petition.crimeChinhId : null,
    moTaChiTiet: contentOf(petition),
    tenCungCap: petition.senderName,
    sdtCungCap: petition.senderPhone,
    diaChiCungCap: petition.senderAddress,
    cccdCungCap: petition.senderIdNumber,
    sinhNamCungCap: petition.senderBirthYear,
    nghiVanDoiTuong: dialog.suspect?.trim() || petition.suspectedPerson,
    noiXayRa: petition.noiXayRa,
    noiXayRaPhuongXa: petition.noiXayRaPhuongXa,
    phuongThucThuDoan: petition.phuongThucThuDoan,
    nguonDon: petition.nguonDon,
    receiveDate: petition.receivedDate,
    ngayTiepNhan: petition.ngayTiepNhanNguonTin,
    ...(petition.laCongNgheCao && { laCongNgheCao: true }),
  });
}
