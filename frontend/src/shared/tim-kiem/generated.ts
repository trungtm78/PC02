// AUTO-GENERATED — SINH TỰ ĐỘNG bởi `cd backend && npm run gen:tim-kiem` — không sửa tay.
// Nguồn: backend/src/common/tim-kiem/khai/*.khai.ts

export type KieuTruongTimKiem = 'chu' | 'ma' | 'ma-cu' | 'ngay' | 'chon' | 'nguoi' | 'doi-tuong' | 'quan-he' | 'ma-thuong' | 'so';

export const TIM_KIEM_DON_THU = [
  { key: 'stt', nhan: 'STT', kieu: 'ma' },
  { key: 'sttCu', nhan: 'STT cũ', kieu: 'ma-cu' },
  { key: 'ngayDeXuat', nhan: 'Ngày đề xuất', kieu: 'ngay' },
  { key: 'loaiThongTin', nhan: 'Loại thông tin', kieu: 'chu' },
  { key: 'nguonDon', nhan: 'Nguồn đơn/Đơn vị giao', kieu: 'chu' },
  { key: 'nguoiGui', nhan: 'Tên cá nhân, cơ quan, tổ chức cung cấp, bị hại', kieu: 'chu' },
  { key: 'tomTat', nhan: 'Tóm tắt nội dung', kieu: 'chu' },
  { key: 'donViGiaiQuyet', nhan: 'Đơn vị giải quyết', kieu: 'chu' },
  { key: 'ketQuaXuLyKhac', nhan: 'Kết quả xử lý, giải quyết khác', kieu: 'chu' },
  { key: 'ketQuaBaoCaoLuc', nhan: 'Thời điểm báo cáo', kieu: 'ngay' },
  { key: 'nguoiNhap', nhan: 'Người nhập', kieu: 'nguoi' },
  { key: 'trangThai', nhan: 'Trạng thái', kieu: 'chon' },
  { key: 'doiTuong', nhan: 'Đối tượng bị tố', kieu: 'chu' },
  { key: 'hanXuLy', nhan: 'Hạn xử lý', kieu: 'ngay' },
  { key: 'ngayTao', nhan: 'Ngày tạo', kieu: 'ngay' },
  { key: 'ngayTiepNhan', nhan: 'Ngày tiếp nhận', kieu: 'ngay' },
  { key: 'ngayTiepNhanNguonTin', nhan: 'Ngày tiếp nhận nguồn tin', kieu: 'ngay' },
  { key: 'ngayVietDon', nhan: 'Ngày viết đơn', kieu: 'ngay' },
  { key: 'ngayGiaoDonViGiaiQuyet', nhan: 'Ngày giao đơn vị giải quyết', kieu: 'ngay' },
  { key: 'ngayPhieuChuyen', nhan: 'Ngày phiếu chuyển', kieu: 'ngay' },
  { key: 'ngayCapCCCD', nhan: 'Ngày cấp CCCD', kieu: 'ngay' },
  { key: 'soPhieuChuyen', nhan: 'Số phiếu chuyển/ Công văn/ Ủy thác điều tra', kieu: 'chu' },
  { key: 'nhanXet', nhan: 'Nhận xét', kieu: 'chu' },
  { key: 'deXuat', nhan: 'Đề xuất xử lý', kieu: 'chu' },
  { key: 'huongXuLy', nhan: 'Hướng xử lý', kieu: 'chon' },
  { key: 'ghiChuTrungDon', nhan: 'Ghi chú trùng đơn', kieu: 'chu' },
  { key: 'baoCaoBanGiamDoc', nhan: 'Trường hợp báo cáo Ban Giám đốc', kieu: 'chu' },
  { key: 'ghiChuKhac', nhan: 'Ghi chú khác', kieu: 'chu' },
  { key: 'phuongThucThuDoan', nhan: 'Phương thức thủ đoạn', kieu: 'chu' },
  { key: 'phanLoaiNguonTin', nhan: 'Phân loại ban đầu', kieu: 'chu' },
  { key: 'laCongNgheCao', nhan: 'Tội phạm công nghệ cao', kieu: 'chon' },
  { key: 'dieuTraVien', nhan: 'Điều tra viên thụ lý', kieu: 'chu' },
  { key: 'soDienThoai', nhan: 'Số điện thoại nguyên đơn', kieu: 'chu' },
  { key: 'namSinh', nhan: 'Sinh năm', kieu: 'chu' },
  { key: 'soCccd', nhan: 'Số căn cước công dân', kieu: 'chu' },
  { key: 'noiCapCccd', nhan: 'Nơi cấp CCCD', kieu: 'chu' },
  { key: 'diaChi', nhan: 'Địa chỉ cá nhân, cơ quan, tổ chức cung cấp, bị hại', kieu: 'chu' },
  { key: 'soQDPhanCongNguonTin', nhan: 'Quyết định phân công giải quyết nguồn tin tội phạm', kieu: 'chu' },
  { key: 'ngayQDPhanCongNguonTin', nhan: 'Ngày ra Quyết định phân công giải quyết nguồn tin tội phạm', kieu: 'ngay' },
  { key: 'soQDTamDinhChiNguonTin', nhan: 'Quyết định Tạm đình chỉ nguồn tin', kieu: 'chu' },
  { key: 'ngayQDTamDinhChiNguonTin', nhan: 'Ngày ra Quyết định Tạm đình chỉ nguồn tin', kieu: 'ngay' },
  { key: 'canCuTamDinhChiNguonTin', nhan: 'Căn cứ Tạm đình chỉ nguồn tin', kieu: 'chu' },
  { key: 'soPhucHoiNguonTin', nhan: 'Số Phục hồi nguồn tin tội phạm', kieu: 'chu' },
  { key: 'ngayPhucHoiNguonTin', nhan: 'Ngày Phục hồi nguồn tin tội phạm', kieu: 'ngay' },
  { key: 'thoiHanUTDT', nhan: 'Thời hạn thực hiện Uỷ thác điều tra', kieu: 'ngay' },
  { key: 'toiDanhChinh', nhan: 'Tội danh chính - BLHS 2015 (nhận định ban đầu)', kieu: 'quan-he' },
  { key: 'soTienBiThietHai', nhan: 'Số tiền bị thiệt hại (triệu Việt nam Đồng)', kieu: 'so' },
  { key: 'soLuongBiHai', nhan: 'Số lượng người bị hại', kieu: 'so', soNguyen: true },
  { key: 'soQuyetDinhKhoiTo', nhan: 'Số Quyết định Khởi tố vụ án', kieu: 'chu' },
  { key: 'ngayKhoiTo', nhan: 'Ngày ra Quyết định Khởi tố vụ án', kieu: 'ngay' },
  { key: 'toiDanhChinhKhoiTo', nhan: 'Tội danh chính khi khởi tố', kieu: 'chu' },
] as const;

export const TIM_KIEM_VU_VIEC = [
  { key: 'stt', nhan: 'STT', kieu: 'ma' },
  { key: 'sttCu', nhan: 'STT cũ', kieu: 'ma-cu' },
  { key: 'ngayDeXuat', nhan: 'Ngày đề xuất', kieu: 'ngay' },
  { key: 'nguonDon', nhan: 'Nguồn đơn/Đơn vị giao', kieu: 'chu' },
  { key: 'nguoiGui', nhan: 'Tên cá nhân, cơ quan, tổ chức cung cấp, bị hại', kieu: 'chu' },
  { key: 'tomTat', nhan: 'Tóm tắt nội dung', kieu: 'chu' },
  { key: 'donViGiaiQuyet', nhan: 'Đơn vị giải quyết', kieu: 'chu' },
  { key: 'ketQuaXuLyKhac', nhan: 'Kết quả xử lý, giải quyết khác', kieu: 'chu' },
  { key: 'nguoiNhap', nhan: 'Người nhập', kieu: 'nguoi' },
  { key: 'trangThai', nhan: 'Trạng thái', kieu: 'chon' },
  { key: 'dieuTraVien', nhan: 'Điều tra viên', kieu: 'nguoi' },
  { key: 'hanXuLy', nhan: 'Hạn xử lý', kieu: 'ngay' },
  { key: 'ngayTao', nhan: 'Ngày tạo', kieu: 'ngay' },
  { key: 'ngayTiepNhanNguonTin', nhan: 'Ngày tiếp nhận nguồn tin', kieu: 'ngay' },
  { key: 'ngayQDPhanCongNguonTin', nhan: 'Ngày QĐ phân công nguồn tin', kieu: 'ngay' },
  { key: 'ngayGiaoDonViGiaiQuyet', nhan: 'Ngày giao đơn vị giải quyết', kieu: 'ngay' },
  { key: 'ngayVietDon', nhan: 'Ngày viết đơn', kieu: 'ngay' },
  { key: 'ngayPhieuChuyen', nhan: 'Ngày phiếu chuyển', kieu: 'ngay' },
  { key: 'ngayCapCCCD', nhan: 'Ngày cấp CCCD', kieu: 'ngay' },
  { key: 'ngayXayRa', nhan: 'Ngày tội phạm xảy ra', kieu: 'ngay' },
  { key: 'capDoToiPham', nhan: 'Phân loại tội phạm', kieu: 'chon' },
  { key: 'toiDanhChinh', nhan: 'Tội danh chính', kieu: 'quan-he' },
  { key: 'tenVuViec', nhan: 'Tên vụ việc', kieu: 'chu' },
] as const;

export const TIM_KIEM_VU_AN = [
  { key: 'stt', nhan: 'STT', kieu: 'ma' },
  { key: 'sttCu', nhan: 'STT cũ', kieu: 'ma-cu' },
  { key: 'ngayDeXuat', nhan: 'Ngày đề xuất', kieu: 'ngay' },
  { key: 'doiTuongBiCan', nhan: 'Đối tượng bị can', kieu: 'doi-tuong' },
  { key: 'nguonDon', nhan: 'Nguồn đơn/Đơn vị giao', kieu: 'chu' },
  { key: 'nguoiGui', nhan: 'Tên cá nhân, cơ quan, tổ chức cung cấp, bị hại', kieu: 'chu' },
  { key: 'tomTat', nhan: 'Tóm tắt nội dung', kieu: 'chu' },
  { key: 'donViGiaiQuyet', nhan: 'Đơn vị giải quyết', kieu: 'chu' },
  { key: 'ketQuaXuLyKhac', nhan: 'Kết quả xử lý, giải quyết khác', kieu: 'chu' },
  { key: 'nguoiNhap', nhan: 'Người nhập', kieu: 'nguoi' },
  { key: 'trangThai', nhan: 'Trạng thái', kieu: 'chon' },
  { key: 'dieuTraVien', nhan: 'Điều tra viên', kieu: 'nguoi' },
  { key: 'ngayTao', nhan: 'Ngày tạo', kieu: 'ngay' },
  { key: 'ngayNhan', nhan: 'Ngày nhận', kieu: 'ngay' },
  { key: 'ngayPhieuChuyen', nhan: 'Ngày phiếu chuyển', kieu: 'ngay' },
  { key: 'ngayKhoiTo', nhan: 'Ngày khởi tố', kieu: 'ngay' },
  { key: 'ngayVietDon', nhan: 'Ngày viết đơn', kieu: 'ngay' },
  { key: 'ngayCapCCCD', nhan: 'Ngày cấp CCCD', kieu: 'ngay' },
  { key: 'ngayTiepNhan', nhan: 'Ngày tiếp nhận', kieu: 'ngay' },
  { key: 'donViGiao', nhan: 'Đơn vị giao', kieu: 'chu' },
  { key: 'soQuyetDinh', nhan: 'Số QĐ/Phiếu', kieu: 'chu' },
  { key: 'doiTuongNghiVan', nhan: 'Đối tượng nghi vấn', kieu: 'chu' },
  { key: 'ketQuaUyThac', nhan: 'Kết quả ủy thác', kieu: 'chu' },
  { key: 'toiDanh', nhan: 'Tội danh', kieu: 'chu' },
  { key: 'toiDanhChinh', nhan: 'Tội danh chính', kieu: 'quan-he' },
  { key: 'thoiHan', nhan: 'Thời hạn', kieu: 'ngay' },
  { key: 'tenVuAn', nhan: 'Tên vụ án', kieu: 'chu' },
] as const;

export const TIM_KIEM_DOI_TUONG = [
  { key: 'hoTen', nhan: 'Họ tên', kieu: 'chu' },
  { key: 'cccd', nhan: 'CCCD', kieu: 'chu' },
  { key: 'vuAn', nhan: 'Vụ án', kieu: 'quan-he' },
  { key: 'trangThai', nhan: 'Trạng thái', kieu: 'chon' },
  { key: 'ngayTao', nhan: 'Ngày tạo', kieu: 'ngay' },
] as const;

export const TIM_KIEM_LUAT_SU = [
  { key: 'hoTen', nhan: 'Họ tên', kieu: 'chu' },
  { key: 'soThe', nhan: 'Số thẻ', kieu: 'chu' },
  { key: 'vanPhong', nhan: 'Văn phòng', kieu: 'chu' },
  { key: 'vuAn', nhan: 'Vụ án', kieu: 'quan-he' },
  { key: 'thanChu', nhan: 'Bị can / Thân chủ', kieu: 'quan-he' },
  { key: 'sdt', nhan: 'SĐT', kieu: 'chu' },
  { key: 'ngayTao', nhan: 'Ngày tạo', kieu: 'ngay' },
] as const;

export const TIM_KIEM_NGUOI_DUNG = [
  { key: 'maCanBo', nhan: 'Mã cán bộ', kieu: 'ma-thuong' },
  { key: 'hoTen', nhan: 'Họ tên', kieu: 'chu' },
  { key: 'email', nhan: 'Email', kieu: 'chu' },
  { key: 'trangThai', nhan: 'Trạng thái', kieu: 'chon' },
  { key: 'dangNhapCuoi', nhan: 'Đăng nhập cuối', kieu: 'ngay' },
] as const;

export const TIM_KIEM_DANH_MUC = [
  { key: 'ma', nhan: 'Mã', kieu: 'ma-thuong' },
  { key: 'ten', nhan: 'Tên danh mục', kieu: 'chu' },
  { key: 'moTa', nhan: 'Mô tả', kieu: 'chu' },
  { key: 'trangThai', nhan: 'Trạng thái', kieu: 'chon' },
] as const;

export const TIM_KIEM_TAI_LIEU = [
  { key: 'tieuDe', nhan: 'Tiêu đề', kieu: 'chu' },
  { key: 'tenTep', nhan: 'Tên tệp', kieu: 'chu' },
  { key: 'moTa', nhan: 'Mô tả', kieu: 'chu' },
  { key: 'loai', nhan: 'Loại', kieu: 'chon' },
  { key: 'vuAn', nhan: 'Vụ án', kieu: 'quan-he' },
  { key: 'vuViec', nhan: 'Vụ việc', kieu: 'quan-he' },
  { key: 'nguoiTaiLen', nhan: 'Người upload', kieu: 'nguoi' },
  { key: 'ngayTaiLen', nhan: 'Ngày upload', kieu: 'ngay' },
] as const;

export const TIM_KIEM_ANH_XA_DIA_CHI = [
  { key: 'phuongCu', nhan: 'Phường/Xã cũ', kieu: 'chu' },
  { key: 'quanCu', nhan: 'Quận/Huyện cũ', kieu: 'chu' },
  { key: 'phuongMoi', nhan: 'Phường/Xã mới', kieu: 'chu' },
  { key: 'tinh', nhan: 'Tỉnh', kieu: 'ma-thuong' },
  { key: 'ghiChu', nhan: 'Ghi chú', kieu: 'chu' },
  { key: 'canXemLai', nhan: 'Trạng thái', kieu: 'chon' },
] as const;

export const TIM_KIEM_NHAT_KY = [
  { key: 'thoiGian', nhan: 'Thời gian', kieu: 'ngay' },
  { key: 'nguoiThucHien', nhan: 'Người thực hiện', kieu: 'nguoi' },
  { key: 'thaoTac', nhan: 'Thao tác', kieu: 'ma-thuong' },
  { key: 'loaiDoiTuong', nhan: 'Loại đối tượng', kieu: 'ma-thuong' },
  { key: 'maDoiTuong', nhan: 'Mã đối tượng', kieu: 'ma-thuong' },
  { key: 'ip', nhan: 'IP', kieu: 'ma-thuong' },
] as const;

export const TIM_KIEM_HUONG_DAN = [
  { key: 'ngay', nhan: 'Ngày', kieu: 'ngay' },
  { key: 'vanDe', nhan: 'Vấn đề', kieu: 'chu' },
  { key: 'donVi', nhan: 'Đơn vị', kieu: 'chu' },
  { key: 'nguoiNhap', nhan: 'Người nhập', kieu: 'nguoi' },
  { key: 'nguoiDuocHuongDan', nhan: 'Người được hướng dẫn', kieu: 'chu' },
  { key: 'trangThai', nhan: 'Trạng thái', kieu: 'chon' },
] as const;

export const TIM_KIEM_KIEN_NGHI = [
  { key: 'maKienNghi', nhan: 'Mã kiến nghị', kieu: 'ma-thuong' },
  { key: 'hoSoLienQuan', nhan: 'Mã hồ sơ liên quan', kieu: 'quan-he' },
  { key: 'noiDung', nhan: 'Nội dung kiến nghị', kieu: 'chu' },
  { key: 'ngayTao', nhan: 'Ngày tạo', kieu: 'ngay' },
  { key: 'donViVks', nhan: 'Đơn vị VKS', kieu: 'chu' },
  { key: 'trangThai', nhan: 'Trạng thái', kieu: 'chon' },
] as const;

export const TIM_KIEM_UY_THAC = [
  { key: 'soUyThac', nhan: 'Số ủy thác', kieu: 'ma-thuong' },
  { key: 'hoSoLienQuan', nhan: 'Hồ sơ liên quan', kieu: 'quan-he' },
  { key: 'noiDung', nhan: 'Nội dung', kieu: 'chu' },
  { key: 'ngayUyThac', nhan: 'Ngày ủy thác', kieu: 'ngay' },
  { key: 'donViNhan', nhan: 'Đơn vị nhận', kieu: 'chu' },
  { key: 'nguoiTao', nhan: 'Người tạo', kieu: 'nguoi' },
  { key: 'trangThai', nhan: 'Trạng thái', kieu: 'chon' },
] as const;

export const TIM_KIEM_TRAO_DOI = [
  { key: 'maHoSo', nhan: 'Mã hồ sơ', kieu: 'ma-thuong' },
  { key: 'loaiHoSo', nhan: 'Loại hồ sơ', kieu: 'chu' },
  { key: 'donViGui', nhan: 'Đơn vị gửi', kieu: 'chu' },
  { key: 'donViNhan', nhan: 'Đơn vị nhận', kieu: 'chu' },
  { key: 'thoiGianKhoiTao', nhan: 'Thời gian khởi tạo', kieu: 'ngay' },
  { key: 'trangThai', nhan: 'Trạng thái', kieu: 'chon' },
] as const;

export const TIM_KIEM_TOI_DANH = [
  { key: 'ma', nhan: 'Mã', kieu: 'ma-thuong' },
  { key: 'ten', nhan: 'Tên tội danh', kieu: 'chu' },
] as const;

export const TIM_KIEM_HO_SO_PHAN_CONG = [
  { key: 'ma', nhan: 'Mã', kieu: 'ma-thuong' },
  { key: 'trichYeu', nhan: 'Trích yếu', kieu: 'chu' },
  { key: 'toiDanh', nhan: 'Tội danh', kieu: 'quan-he' },
  { key: 'toiDanhKhac', nhan: 'Tội danh khác', kieu: 'chu' },
  { key: 'noiXayRa', nhan: 'Nơi xảy ra', kieu: 'chu' },
  { key: 'canBoNhap', nhan: 'Cán bộ nhập', kieu: 'chu' },
  { key: 'truongPhoPhuong', nhan: 'Trưởng/Phó Công an phường', kieu: 'chu' },
  { key: 'sdtTruongPhoPhuong', nhan: 'SĐT Trưởng/Phó Công an phường', kieu: 'ma-thuong' },
  { key: 'dtvPhuong', nhan: 'ĐTV được phường phân công', kieu: 'chu' },
  { key: 'sdtDtvPhuong', nhan: 'SĐT ĐTV được phường phân công', kieu: 'ma-thuong' },
  { key: 'loaiHoSo', nhan: 'Loại hồ sơ', kieu: 'chon' },
  { key: 'phanCong', nhan: 'Phân công', kieu: 'chon' },
  { key: 'ngayTrinh', nhan: 'Ngày trình', kieu: 'ngay' },
  { key: 'hanBaoKetQua', nhan: 'Hạn báo kết quả', kieu: 'ngay' },
] as const;

export const TIM_KIEM_SO_TAM_DINH_CHI = [
  { key: 'ma', nhan: 'Mã', kieu: 'ma' },
  { key: 'dieuLuat', nhan: 'Điều luật', kieu: 'quan-he' },
  { key: 'toiDanh', nhan: 'Tội danh', kieu: 'chu' },
  { key: 'noiDung', nhan: 'Nội dung', kieu: 'chu' },
  { key: 'ngayTiepNhan', nhan: 'Ngày tiếp nhận', kieu: 'ngay' },
  { key: 'ngayXayRa', nhan: 'Ngày xảy ra', kieu: 'ngay' },
  { key: 'phanLoai', nhan: 'Phân loại', kieu: 'chon' },
  { key: 'soQDPhanCong', nhan: 'Số QĐ phân công', kieu: 'chu' },
  { key: 'ngayQDPhanCong', nhan: 'Ngày QĐ phân công', kieu: 'ngay' },
  { key: 'soQDKhoiTo', nhan: 'Số QĐ khởi tố vụ án', kieu: 'chu' },
  { key: 'ngayQDKhoiTo', nhan: 'Ngày QĐ khởi tố vụ án', kieu: 'ngay' },
  { key: 'soQuyetDinh', nhan: 'Số QĐ TĐC/ĐC', kieu: 'chu' },
  { key: 'ngayQuyetDinh', nhan: 'Ngày QĐ TĐC/ĐC', kieu: 'ngay' },
  { key: 'canCuDieuLuat', nhan: 'Căn cứ (điểm, khoản, điều)', kieu: 'chu' },
  { key: 'canCuNoiDung', nhan: 'Căn cứ (nội dung)', kieu: 'chu' },
  { key: 'thoiHieu', nhan: 'Ngày hết thời hiệu', kieu: 'ngay' },
  { key: 'tinhTrangHoSo', nhan: 'Tình trạng hồ sơ', kieu: 'quan-he' },
  { key: 'ketQuaGiaiQuyet', nhan: 'Kết quả giải quyết', kieu: 'quan-he' },
  { key: 'donViLuuGiu', nhan: 'Đơn vị lưu giữ', kieu: 'quan-he' },
  { key: 'canBoQuanLy', nhan: 'Cán bộ quản lý', kieu: 'nguoi' },
  { key: 'canBoGhiTay', nhan: 'Cán bộ quản lý (chưa có tài khoản)', kieu: 'chu' },
  { key: 'biCan', nhan: 'Bị can', kieu: 'quan-he' },
  { key: 'trangThai', nhan: 'Trạng thái', kieu: 'chon' },
  { key: 'ghiChu', nhan: 'Ghi chú', kieu: 'chu' },
] as const;

export const TIM_KIEM_BI_CAN_SO_TAM_DINH_CHI = [
  { key: 'hoTen', nhan: 'Họ tên', kieu: 'chu' },
] as const;

export const TIM_KIEM_TO_CONG_TAC = [
  { key: 'ma', nhan: 'Mã', kieu: 'ma-thuong' },
  { key: 'ten', nhan: 'Tên tổ', kieu: 'chu' },
] as const;
