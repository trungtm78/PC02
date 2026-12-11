# -*- coding: utf-8 -*-
"""Shared declaration helper for the suspension/discontinuation register UAT scenarios.

One call to S() declares one scenario. `_build.py` turns the declarations into the
hand-off files (`uat.json` + Markdown) of each group folder and into the coverage rows.
Scenario text is Vietnamese by project rule; identifiers stay English.
"""

CASES = []

FOLDERS = {
    "01": "01-danh-sach",
    "02": "02-form-nhap-tay",
    "03": "03-chuyen-tu-ho-so",
    "04": "04-phuc-hoi-het-thoi-hieu",
    "05": "05-thoi-hieu-canh-bao-ra-soat",
    "06": "06-nhap-excel",
    "07": "07-gan-gop-luu-tru-xoa",
    "08": "08-quyen-nhat-ky",
    "09": "09-nap-du-lieu-cu",
    "10": "10-phi-chuc-nang",
    "11": "11-hoi-quy",
    "12": "12-hanh-trinh",
}

FOLDER_TITLES = {
    "01": "Danh sách hai sổ",
    "02": "Form bản ghi và nhập tay",
    "03": "Chuyển từ Vụ việc và Vụ án",
    "04": "Phục hồi và hết thời hiệu",
    "05": "Thời hiệu, cảnh báo, rà soát",
    "06": "Nhập Excel",
    "07": "Gắn, gộp, sửa, lưu trữ, xoá",
    "08": "Quyền, nhật ký, dữ liệu sai",
    "09": "Nạp dữ liệu đang có",
    "10": "Phi chức năng",
    "11": "Hồi quy (hành vi đang có)",
    "12": "Hành trình người dùng",
}


def S(id, title, ac, pre, data, steps, exp, bug, who="cb1", t="GREEN", p="P1", s="S2",
      plat="web", ref="", qr="", src="", reg="", clock="", pol="live", why="", note="",
      pend="", trans=None, j=""):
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
    """
    CASES.append(dict(id=id, title=title, ac=ac.split(), pre=pre, data=data, steps=steps,
                      exp=exp, bug=bug, who=who, t=t, p=p, s=s, plat=plat, ref=ref,
                      qr=qr.split(), src=src, reg=reg, clock=clock, pol=pol, why=why,
                      note=note, pend=pend, trans=trans, j=j))
