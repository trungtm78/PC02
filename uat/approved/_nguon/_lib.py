# -*- coding: utf-8 -*-
"""Shared declaration helper for the unit accounts / result history UAT scenarios.

One call to S() declares one scenario; `_build.py` turns the declarations into `uat.json` + Markdown per group and the
coverage rows. Scenario text is Vietnamese by project rule; identifiers stay English.
"""

CASES = []

API = "/api/v1"
# Accounts of the sample data (`_bo-du-lieu-mau.md`). Allowed lists come from the matrix of SPEC section 2.
PERSONA = {
    "t7a": "don-vi (tct7.canbo, Tổ công tác Số 7)", "t7b": "don-vi (tct7.canbo2, Tổ công tác Số 7)",
    "t7t": "don-vi, trưởng (tct7.truong)", "t8a": "don-vi (tct8.canbo, Tổ công tác Số 8)",
    "t10a": "don-vi (tct10.canbo, Tổ công tác Số 10)", "d4a": "don-vi (doi4.canbo, Đội 4)",
    "d4t": "don-vi, trưởng (doi4.truong)", "cs2a": "don-vi (cs2.canbo, Cơ sở 2, chưa có đơn)",
    "d1a": "doi-1 (cán bộ Đội 1)", "d1b": "doi-1 (cán bộ Tổ 2 – Đội 1)", "dp": "nguoi-dieu-phoi",
    "cp": "nguoi-duoc-cap (cán bộ Đội 3)", "ql": "quan-tri (ADMIN)", "ql2": "quan-tri thứ hai (ADMIN)",
    "ph": "phuong-xa (Công an phường A)", "ph2": "phuong-xa khác (phường B)", "td": "pc02-tham-dinh",
    "vh": "nguoi-van-hanh (dòng lệnh)",
}
PETITION_ACCOUNTS = ["t7a", "t7b", "t7t", "t8a", "t10a", "d4a", "d4t", "cs2a", "d1a", "d1b", "dp", "ql", "ql2"]

FOLDERS = {
    "01": "01-pham-vi-don-thu", "02": "02-lich-su-ket-qua", "03": "03-cot-thoi-diem", "04": "04-quyen-du-lieu",
    "05": "05-cong-cu", "06": "06-ho-so-phan-cong", "07": "07-nhat-ky-phi-chuc-nang", "08": "08-hoi-quy", "09": "09-hanh-trinh",
}
FOLDER_TITLES = {
    "01": "Phạm vi và quyền trên Đơn thư", "02": "Lịch sử kết quả xử lý", "03": "Cột Thời điểm báo cáo",
    "04": "Quyền quản lý dữ liệu", "05": "Công cụ nạp đơn vị và tài khoản", "06": "Liên hệ trên hồ sơ phân công",
    "07": "Nhật ký và phi chức năng", "08": "Hồi quy (hành vi đang có)", "09": "Hành trình người dùng",
}


def S(id, title, ac, pre, data, steps, exp, bug, who="t7a", t="GREEN", p="P1", s="S2",
      plat="web", ref="", qr="", src="", reg="", clock="", pol="live", why="", note="",
      pend="", trans=None, j="", access=None, db=None, audit=None, idem=None, perf=None):
    """Declare one scenario.

    id     "GG-NN" (group, running number)      ac    space-separated AC codes
    pre    preconditions                         data  test data used
    steps  list of user actions                  exp   list of checkable expected results
    bug    the concrete defect this scenario catches
    who    account of the sample data set        t     scenario type (hand-off schema)
    ref    flow / screen of the SPEC             qr    space-separated QR codes checked on the way
    src    extra SPEC anchors (BR, V, E, G)      reg   existing route/screen pinned (regression)
    clock  frozen server clock, Vietnam time     pol   backend policy; `why` is mandatory when mocked
    pend   deep block that cannot be declared before the new routes exist
    trans  state transition block {from,to,allowed}
    j      journey code for the walk-through scenarios
    access / db / audit / idem / perf   the deep-test blocks `access`, `db_assert`, `audit_assert`, `idempotency`,
           `perf_budget` of the hand-off schema; `t` must name the type that asks for them (SECURITY / PERMISSIONS,
           DATA, PERFORMANCE; a STATE scenario keeps `trans` and may carry `db` to prove the state did not move)
    """
    CASES.append(dict(id=id, title=title, ac=ac.split(), pre=pre, data=data, steps=steps,
                      exp=exp, bug=bug, who=who, t=t, p=p, s=s, plat=plat, ref=ref,
                      qr=qr.split(), src=src, reg=reg, clock=clock, pol=pol, why=why,
                      note=note, pend=pend, trans=trans, j=j, access=access, db=db, audit=audit,
                      idem=idem, perf=perf))
