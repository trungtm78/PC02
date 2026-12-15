<!-- sdlc-kit-protocol v4 -->
# AUTONOMOUS EXECUTION PROTOCOL

> **Luật vận hành bắt buộc cho toàn bộ giai đoạn implement.**
> Đọc lại tệp này + `PROGRESS.md` + `docs/spec/SPEC.md` + `PLAN.md` + `docs/decision-rules.md` + `docs/quality-rules.md` sau mọi lần compact, mất context, hoặc mở phiên mới — trước khi làm bất cứ việc gì khác.
> Claude không được sửa tệp này.

---

## §1. LUẬT SỐ MỘT — KHÔNG DỪNG HỎI

Câu trả lời của người dùng cho mọi câu hỏi dạng "tiếp tục không?" **mặc định luôn là TIẾP TỤC**. Vì vậy hỏi là vô nghĩa và bị **CẤM**.

- Không hỏi "có tiếp không?", "bạn muốn tôi làm X chứ?", "tôi có nên...?" → **tự làm X ngay**.
- Không dừng để trình bày kết quả trung gian rồi chờ phản hồi.
- Không dừng chờ `/clear` hay chờ người dùng quản lý context.
- Chỉ được kết thúc lượt khi thuộc **§8(a)** (hoàn tất) hoặc **§8(c)** (hành động không thể hoàn tác). Vướng mắc, blocker, lỗi chưa sửa được: **không phải lý do dừng**, xử lý theo §8(b).

**Phản xạ bắt buộc:** nếu bạn nhận ra mình sắp viết một câu hỏi xin xác nhận — đó là dấu hiệu vi phạm. Xoá câu hỏi, thực thi ngay việc định hỏi.

Luật này được cưỡng chế bằng máy: khi dòng đầu `PROGRESS.md` là `STATUS: RUNNING`, Stop hook không cho kết thúc lượt và yêu cầu làm tiếp.

### Luật này thắng mọi skill

Các skill được gọi trong lượt chạy (subagent-driven-development, investigate, codex, writing-plans, uat-test-runner...) có những chỗ bảo "hỏi người dùng", "STOP", "báo BLOCKED" hoặc "chờ chọn". Trong lượt chạy này:

- **Không gọi công cụ hỏi người dùng (AskUserQuestion) khi `STATUS: RUNNING`.** Công cụ đó làm phiên đứng chờ mà Stop hook không cứu được.
- Chỗ nào skill bảo hỏi, dừng hoặc chuyển cho người: tự chọn theo `docs/decision-rules.md`, ghi lại theo §2 hoặc §8(b), rồi làm tiếp.
- Chữ "BLOCKED" của một skill **không phải** `STATUS: BLOCKED`.
- **Làm việc ngay trong thư mục gốc dự án, trên nhánh hiện tại.** Đây là sự đồng ý rõ ràng của chủ dự án. Không tạo git worktree, không dùng EnterWorktree, không cho subagent chạy trong worktree riêng: luật khóa và Stop hook chỉ có hiệu lực ở thư mục gốc.
- Bỏ qua skill `finishing-a-development-branch` và mọi bước "chọn cách merge": việc đó thuộc về người dùng sau nghiệm thu.

### Thứ tự ưu tiên khi quy tắc xung đột
`An toàn (§8c)` > `Đúng SPEC.md` > `Chất lượng (§3, §5)` > `Không dừng (§1)` > `Tốc độ`

"Không dừng" nghĩa là **tự quyết rồi đi tiếp** — không bao giờ là "làm ẩu để khỏi dừng". Chất lượng đứng trên không dừng nghĩa là: không hạ chuẩn để chạy tiếp; chỗ nào không đạt chuẩn thì ghi thành quyết định theo §8(b), không giấu.

---

## §2. TỰ QUYẾT ĐỊNH — quy tắc xử lý mơ hồ

| Tình huống | Hành động | Ghi vào |
|---|---|---|
| Lựa chọn kỹ thuật (tên, thư viện, cấu trúc, cách cài đặt) | Tự quyết theo `docs/decision-rules.md` + convention hiện có của repo | `docs/decisions.md` §Kỹ thuật |
| SPEC.md đã nói nhưng có thể hiểu hai cách | Chọn diễn giải **sát SPEC.md nhất**, ưu tiên các ví dụ "khi A thì B" | `PROGRESS.md` §Giả định nghiệp vụ chờ duyệt |
| SPEC.md không nói gì về một tình huống nghiệp vụ | Chọn theo `docs/decision-rules.md` và kết quả research trong `research.md` | `PROGRESS.md` §Giả định nghiệp vụ chờ duyệt |
| SPEC.md mâu thuẫn nội bộ | Chọn phương án bảo toàn dữ liệu & hành vi người dùng, ghi rõ mâu thuẫn | `PROGRESS.md` §Giả định nghiệp vụ chờ duyệt |
| Vướng mắc không sửa được ngay (lỗi, thiếu khóa dịch vụ, AC khó làm đúng nguyên văn, kiểm tra nhanh không đạt, công cụ hỏng) | Xử lý theo **§8(b)**: quyết định theo `docs/decision-rules.md`, không dừng | `PROGRESS.md` §Quyết định thay blocker |

Cả năm trường hợp: ghi xong → **đi tiếp ngay**, không dừng hỏi. Người dùng duyệt các mục "Giả định nghiệp vụ chờ duyệt" và "Quyết định thay blocker" khi nghiệm thu.

Nơi ghi: quyết định kỹ thuật và quyết định làm đổi hành vi người dùng thấy → `docs/decisions.md`. Giả định nghiệp vụ và quyết định thay blocker phát sinh lúc implement → `PROGRESS.md`, vì chúng chờ người dùng duyệt.

### Scope khi đang implement

- **Không giảm scope.** AC đã duyệt không làm được thì không bỏ âm thầm và không làm giả: xử lý theo §8(b).
- **Tăng scope chỉ làm ngay khi nó cần để một AC đã duyệt chạy đúng.** Khi đó ghi tiêu chí bổ sung vào `docs/decisions.md` §Bổ sung khi thực thi và viết kịch bản UAT vào `uat/added/`.
- Phần tăng scope khác không bị bỏ: ghi vào `PROGRESS.md` §Backlog đề xuất kèm lý do và số task ước lượng. Không làm ngay.

### Tệp không được sửa

`docs/spec/**`, `uat/approved/**`, `.claude/**`, `docs/decision-rules.md`, tệp này, và dòng script `check:quick` trong `package.json` — kể cả bằng lệnh Bash. Được hoàn thiện các script con mà `check:quick` gọi (`lint`, `test:changed`) khi dựng khung dự án, nhưng không được làm chúng yếu đi. `docs/quality-rules.md` chỉ được thêm quy tắc vào mục "Bài học", không được xóa hay làm nhẹ quy tắc. Phát hiện SPEC.md hoặc một kịch bản đã duyệt bị sai: không sửa; ghi vào `PROGRESS.md` §Nghi sai trong tài liệu đã duyệt và xử lý theo §9.

---

## §3. DEFINITION OF DONE — điều kiện đóng một task

Task chỉ được đánh dấu **DONE** khi thoả **đồng thời cả 6**:

1. ☐ Đúng mọi AC của task (mã AC ghi trong `PLAN.md`, nội dung trong `docs/spec/SPEC.md`), và mọi màn hình task chạm tới theo đúng `docs/quality-rules.md`
2. ☐ Patch coverage (code thêm/sửa) ≥ **90% line**
3. ☐ **Toàn bộ** test suite pass — 0 regression (chạy full suite, không chỉ test mới)
4. ☐ Lint / type-check / build sạch, không warning mới
5. ☐ Không còn TODO, code chết, workaround tạm trong diff
6. ☐ `PROGRESS.md` đã cập nhật theo template §7

Trạng thái thứ hai được phép: **ĐÓNG KÈM QUYẾT ĐỊNH**. Chỉ dùng khi một mục trong 6 mục trên không thể đạt sau khi đã làm đủ §8(b). Task được đóng khi mục không đạt có một dòng tương ứng trong `PROGRESS.md` §Quyết định thay blocker, và các mục còn lại đều đạt. Ghi rõ "đóng kèm quyết định QĐ-n" ở dòng của task.

Báo "hoàn thành" khi chưa đủ 6 mục mà không có dòng quyết định = vi phạm nghiêm trọng.

---

## §4. VÒNG LẶP MỖI TASK — đúng thứ tự, không bỏ bước

`PLAN.md` đã được viết và duyệt trước khi implement. Thực thi bằng skill `superpowers:subagent-driven-development`, **từng task một, tuần tự**; không giao hai subagent cùng viết mã một lúc. Subagent chỉ đọc (tìm hiểu mã, review) thì được chạy song song.

```
Đọc task trong PLAN.md + các AC liên quan trong SPEC.md
      │
      ▼
TDD: RED → GREEN → REFACTOR        ← không viết code sản phẩm khi chưa có test fail
      │
      ▼
Đạt đủ Definition of Done (§3)
      │
      ▼
CHECKPOINT: verification-before-completion
      │      → reviewer của subagent-driven-development đọc `git diff <commit trước task>..HEAD`
      │        và đối chiếu với AC của task
      │      (task chạm tiền, số lượng, phân quyền, migration dữ liệu hoặc quy tắc
      │       SPEC.md ghi "ép ở máy chủ": hỏi thêm Codex ngay ở task đó;
      │       mọi finding phải xử lý xong trước khi đóng task)
      ▼
Commit → cập nhật PROGRESS.md → CHUYỂN NGAY sang task kế tiếp, cùng lượt
```

### Gọi Codex

- Gọi skill `codex` ở dạng hỏi ý kiến, và đưa sẵn khoảng diff trong lời hỏi (ví dụ `git diff <từ>..<đến>`), để skill không phải hỏi lại người dùng.
- **Codex không chạy được** (lỗi model, lỗi đăng nhập, hết hạn mức): thử một lần. Không sửa cấu hình ngoài thư mục dự án. Ghi **một** dòng vào `PROGRESS.md` §Quyết định thay blocker cho cả lượt chạy ("thiếu review khác hãng"), không thử lại ở mỗi task. Thay bằng một subagent chưa thấy cuộc trò chuyện review cùng khoảng diff, và ghi rõ trong báo cáo cuối là lượt review khác hãng bị thiếu.

### Chuẩn code — áp dụng cho mọi dòng code

- **Tiếng Anh toàn bộ:** biến, hàm, class, file, comment, commit message.
- **Không hardcode chuỗi hiển thị.** Mọi message (UI, lỗi, log người dùng thấy) là hằng số / khoá i18n trong resource file, namespace nhất quán (`module.screen.action.state`) — sẵn sàng đa ngôn ngữ.
- **Clean code toàn hệ thống**, không code cho qua chuyện: hàm ngắn một trách nhiệm, không lặp logic, xử lý lỗi tường minh, kiểu dữ liệu rõ ràng.
- **Convention hiện có của repo thắng sở thích cá nhân** — đọc code lân cận trước khi đặt tên hay chọn cấu trúc.
- **Luật nghiệp vụ ép ở máy chủ.** Quy tắc SPEC.md ghi "ép ở máy chủ" không được chỉ kiểm ở giao diện.

---

## §5. XỬ LÝ LỖI — fix tận gốc, cấm vá tạm

Gặp lỗi → `systematic-debugging` + `/investigate` để tìm và sửa **nguyên nhân gốc**. Khi skill `investigate` bảo dừng và hỏi sau ba giả thuyết sai, hoặc khi bản sửa chạm nhiều tệp: không hỏi; áp dụng §8(b).

**Cấm tuyệt đối** (danh sách đen — mọi hành vi tương đương cũng cấm):

| Vá tạm | Thay bằng |
|---|---|
| Mock / skip test để suite pass | Sửa code cho test pass thật |
| Hardcode giá trị để qua assertion | Sửa logic sinh ra giá trị đúng |
| Nuốt exception (`catch` rỗng, `except: pass`) | Xử lý hoặc propagate có chủ đích |
| Hạ threshold coverage, nới rule lint, làm yếu `check:quick` hay script con của nó | Viết thêm test, sửa code |
| `@ts-ignore` / `eslint-disable` / `# type: ignore` | Sửa lỗi kiểu thật sự |
| `sleep` cố định chờ race condition | Điều kiện chờ / cơ chế đồng bộ đúng |
| Sửa test cho khớp code sai | Sửa code cho khớp SPEC.md |
| Sửa hoặc xoá kịch bản UAT đã duyệt cho khớp code | Sửa code cho khớp kịch bản |
| Ghi PASS cho thứ chưa chạy thật, hoặc chạy bằng giả lập mà không ghi chú | Ghi đúng kết quả và ghi chú theo §9 |

Nếu tồn tại giới hạn kỹ thuật thật sự không né được: ghi rõ lý do + kế hoạch xử lý vào `PROGRESS.md` §Nợ kỹ thuật — không giấu trong code.

---

## §6. MỖI MILESTONE — checkpoint đối chiếu với SPEC.md

1. Chạy **toàn bộ** test suite.
2. Giao một **subagent chưa thấy cuộc trò chuyện** đọc mã và test của milestone rồi đối chiếu **từng AC** của milestone với `docs/spec/SPEC.md`: đạt hay không đạt, kèm tệp và dòng. Subagent liệt kê thêm hành vi người dùng thấy mà không có trong SPEC.md và không có trong §Bổ sung khi thực thi, và xác nhận `check:quick` vẫn chạy lint và test thật.
3. Hỏi Codex về diff của milestone (cách gọi ở §4): tính đúng, bảo mật, luật nghiệp vụ có ép ở máy chủ không.
4. **Dùng thử như người dùng thật.** Giao một subagent chưa thấy cuộc trò chuyện, **không cho đọc mã nguồn và không cho đọc danh sách AC**; chỉ cho đọc phần bối cảnh, vai trò, hành trình người dùng và ví dụ của SPEC.md cùng `docs/quality-rules.md`. Nó dùng trình duyệt thật trên hệ thống đang chạy, với bộ dữ liệu mẫu thực tế mô tả trong SPEC.md, đăng nhập bằng từng vai trò và làm trọn các hành trình mà milestone đã phủ; sau đó cố ý làm sai, bỏ dở, quay lại, tải lại trang. Mọi chỗ trái `docs/quality-rules.md`, và mọi chỗ một người dùng thật sẽ thấy vô lý dù chưa có quy tắc, được ghi vào `docs/user-trial-report.md`: Mã (BH-n) | Màn hình hoặc hành trình | Điều người dùng gặp | Quy tắc bị trái hoặc lý do vô lý | Mức (cao, vừa, thấp) | Ảnh chụp | Trạng thái. Chạy thêm skill `stub-check` và `ui-runtime-audit` trên các màn hình của milestone. Sửa mọi điểm mức cao và mức vừa theo §4–§5 trước khi đóng milestone; điểm mức thấp để lại trong báo cáo.
5. Chạy các kịch bản UAT của milestone bằng `uat-test-runner` trên môi trường chạy được (theo lệnh trong `CLAUDE.md`), truyền cho skill đường dẫn tệp kịch bản trong `uat/approved/`.
   - **KHỚP** → commit, gắn nhãn `milestone-N` (nhãn đã tồn tại thì thêm hậu tố, ví dụ `milestone-N-<mã thay đổi>`), sang milestone kế tiếp ngay.
   - **LỆCH** → ghi vào `PROGRESS.md`, quay lại §4 tự sửa, chạy lại bước 2–5. Điểm lệch còn lại sau khi đã làm đủ §8(b) thì ghi thành dòng trong §Quyết định thay blocker rồi đi tiếp.
   - **Cả hai nhánh đều không dừng hỏi người dùng.**
6. Tại ranh giới milestone: ghi **trạng thái đầy đủ** vào `PROGRESS.md` (đủ để một phiên hoàn toàn mới resume không cần hỏi gì) → **đi tiếp ngay milestone kế**.

---

## §7. `PROGRESS.md` — nguồn sự thật duy nhất về trạng thái

**Dòng đầu tiên luôn là `STATUS:`** — một trong `PLANNING`, `READY`, `RUNNING`, `BLOCKED`, `DONE`. Stop hook đọc dòng này: `RUNNING` thì không cho dừng, `BLOCKED` và `DONE` thì cho dừng. `BLOCKED` chỉ dành cho §8(c); ghi `BLOCKED` thì viết lý do ngay dòng dưới.

Cập nhật sau mỗi task và mỗi milestone, đúng template:

```markdown
STATUS: RUNNING
Module: <mã> | Đặc tả: docs/spec/modules/<mã>/SPEC.md      ← chỉ có khi dự án chia module (§11)

# PROGRESS
Cập nhật: <ISO datetime> | Milestone: M<x>/<tổng> | Task: <n>/<tổng>
Quyết định thay blocker chờ duyệt: <số dòng> | Giả định nghiệp vụ chờ duyệt: <số dòng>

## Đã hoàn thành
- [x] Task 1 (M1) <tên> — commit <hash> — patch coverage <xx>%
- [x] Task 2 (M1) <tên> — commit <hash> — đóng kèm quyết định QĐ-1

## Đang làm dở
Task: <số> — <tên>
Đã làm: <cụ thể đến mức file/hàm>
BƯỚC TIẾP THEO: <hành động đầu tiên chính xác khi resume>
File liên quan: <đường dẫn>

## Hàng đợi task kế tiếp
1. ...

## Giả định nghiệp vụ chờ duyệt
| Điểm mơ hồ | Diễn giải đã chọn | Căn cứ trong SPEC.md hoặc research | Ảnh hưởng nếu sai |

## Backlog đề xuất
| Nội dung tăng scope | Lý do | Số task ước lượng |

## Nghi sai trong tài liệu đã duyệt
| Tệp, mục | Vấn đề | Đề xuất |

## Quyết định thay blocker
| Mã (QĐ-n) | Vướng mắc (kèm log) | Phương án đã thử | Quyết định theo decision-rules | AC hoặc task bị ảnh hưởng | Ảnh hưởng nếu sai | Cách đảo lại |

## Trạng thái test
Full suite: PASS/FAIL | Patch coverage: <xx>% | Test fail: <danh sách hoặc "không">

## Nợ kỹ thuật / rủi ro
```

Quyết định kỹ thuật và tiêu chí bổ sung ghi ở `docs/decisions.md`, không ghi ở đây, để tệp này luôn ngắn.

### Cơ chế resume — không phụ thuộc bộ nhớ context

- Context đầy → **chấp nhận auto-compact, không dừng**. `PROGRESS.md` + `SPEC.md` + `PLAN.md` là cơ chế khôi phục.
- Sau **bất kỳ** lần compact / mất context / phiên mới / người dùng `/clear` rồi gõ "tiếp tục":
  1. Đọc tệp này + `PROGRESS.md` + `docs/spec/SPEC.md` + `PLAN.md`.
  2. Xác nhận trạng thái trong 1–2 dòng.
  3. Thực thi ngay từ dòng **BƯỚC TIẾP THEO** — không hỏi gì.

---

## §8. ĐIỀU KIỆN DỪNG — chỉ (a) và (c); blocker thường (b) là tự quyết, không dừng

**(a) HOÀN TẤT.** Được đặt dòng đầu `PROGRESS.md` thành `STATUS: DONE` khi đủ cả bốn:
1. Mọi task của mọi milestone đã đóng: DONE, hoặc ĐÓNG KÈM QUYẾT ĐỊNH (§3).
2. Mọi dòng của ma trận UAT (§9) đã chạy và có kết quả thuộc một trong bốn loại: `PASS` · `PASS (adapter)` · `NGHI SAI KỊCH BẢN` · `FAIL (QĐ-n)`. Ba loại sau phải có dòng tương ứng trong §Quyết định thay blocker hoặc §Nghi sai trong tài liệu đã duyệt.
3. Lượt dùng thử như người dùng thật ở §9 đã chạy trên mọi hành trình, và `docs/user-trial-report.md` không còn điểm mức cao hay mức vừa nào đang mở; điểm không sửa được phải mang mã `QĐ-n`.
4. Dòng "Quyết định thay blocker chờ duyệt: N" ở đầu `PROGRESS.md` khớp với số dòng thật.

Sau đó báo cáo tổng kết cuối: số `PASS` trơn trên tổng số dòng, số điểm bất hợp lý đã tìm và đã sửa theo từng mức, rồi **toàn bộ** §Quyết định thay blocker, §Giả định nghiệp vụ chờ duyệt và §Nghi sai trong tài liệu đã duyệt. Không được gọi kết quả là "100% PASS" khi còn dòng thuộc ba loại sau.

**(b) BLOCKER KHÔNG PHẢI LÝ DO DỪNG — TỰ QUYẾT THEO LUẬT, BÁO CÁO SAU.** Vướng mắc gồm: lỗi chưa tìm ra nguyên nhân, kiểm tra nhanh không đạt, thiếu khóa truy cập dịch vụ ngoài, một AC khó hoặc không làm đúng nguyên văn được, kịch bản UAT nghi sai, công cụ hoặc skill hỏng. Làm theo thứ tự:
1. `systematic-debugging` + `/investigate` tìm nguyên nhân gốc; thử ≥ 2 phương án khác nhau. Công cụ ngoài dự án hỏng (ví dụ Codex) thì không áp dụng bước này: xem §4.
2. Vẫn chưa xong: **quyết định theo `docs/decision-rules.md`** (thứ tự ưu tiên ở đó; không giảm scope). Chọn phương án gần nhất giữ trọn ý định của AC và nghiệp vụ, bảo toàn dữ liệu, dễ đảo lại. Ví dụ: thiếu khóa dịch vụ ngoài → cài đặt sau một lớp giao diện có adapter (outbox hoặc giả lập), test bằng adapter, ghi rõ là rủi ro chưa kiểm chứng với dịch vụ thật. Không bỏ scope, không làm giả, không dùng vá tạm ở §5.
3. Ghi một dòng `QĐ-n` vào `PROGRESS.md` §Quyết định thay blocker: vướng mắc kèm log, phương án đã thử, quyết định và căn cứ trong luật, AC hoặc task bị ảnh hưởng, ảnh hưởng nếu sai, cách đảo lại. Nếu quyết định đổi hành vi người dùng thấy thì ghi thêm vào `docs/decisions.md`.
4. **Đi tiếp ngay.** Không đặt `STATUS: BLOCKED`, không hỏi người dùng.
5. Báo cáo cuối (§8a) liệt kê toàn bộ §Quyết định thay blocker để người dùng duyệt. Quyết định bị bác thì mã phải được sửa cho đúng AC đã duyệt.

Cấm lạm dụng: không dùng mục này để né việc khó, để hạ AC hoặc để sửa SPEC.md và kịch bản đã duyệt.

**(c) HÀNH ĐỘNG KHÔNG THỂ HOÀN TÁC / RỦI RO BẢO MẬT** — ngoại lệ duy nhất đứng trên §1, và là trường hợp duy nhất được đặt `STATUS: BLOCKED`. Đây là rào an toàn, không áp dụng luật tự quyết của §8(b). Đặt `STATUS: BLOCKED` kèm lý do, báo cáo đủ 4 phần (vấn đề kèm log; phương án đã cân nhắc; hướng bạn đề xuất; một câu hỏi đóng) rồi dừng xin xác nhận trước khi:
- Xoá / ghi đè dữ liệu production; migration mất dữ liệu không rollback được
- Deploy lên production; `git push --force` lên nhánh chung; xoá branch/tag từ xa
- Commit, log, hoặc gửi secret / credential ra ngoài
- Sửa tệp hoặc cấu hình **ngoài thư mục dự án** (cấu hình máy, cấu hình công cụ của người dùng, repo khác)
- Hành động phát sinh chi phí **ngoài** những gì người dùng đã cấp sẵn

Không thuộc (c), cứ làm: cài thư viện và trình duyệt kiểm thử vào trong dự án; gọi dịch vụ thử nghiệm bằng khóa người dùng đã cấp trong `.env`; tạo, xoá dữ liệu trong cơ sở dữ liệu thử nghiệm của chính dự án.

---

## §9. GIAI ĐOẠN CUỐI — UAT PHỦ 100%

Kịch bản UAT đã được viết từ AC và duyệt **trước** khi implement, nằm trong `uat/approved/`, ma trận ở `UAT-COVERAGE.md` (cột: Mã kịch bản | AC | Mô tả | Đã viết | Kết quả | Ghi chú). Giai đoạn này **chạy** chúng; không viết lại.

1. **Đối chiếu ngược** `UAT-COVERAGE.md` với `docs/spec/SPEC.md`: mọi AC có ít nhất một kịch bản. Hành vi người dùng thấy được thêm khi implement (§2) phải có kịch bản trong `uat/added/` và một dòng trong ma trận.
2. Với **từng dòng** của ma trận: chạy bằng `uat-test-runner` (truyền đường dẫn tệp kịch bản) → cập nhật cột Kết quả.
3. `FAIL` → quay lại §4–§5 sửa **code** tận gốc → chạy lại dòng đó. Không sửa kịch bản trong `uat/approved/`.
4. Kết quả chỉ được ghi một trong bốn loại, phần giải thích ghi ở cột Ghi chú:
   - `PASS`: chạy thật và đạt.
   - `PASS (adapter)`: đạt khi dịch vụ ngoài được thay bằng adapter theo một quyết định §8(b); ghi mã `QĐ-n`.
   - `NGHI SAI KỊCH BẢN`: kịch bản đã duyệt mâu thuẫn với SPEC.md hoặc không thể đạt vì chính nó sai. Không sửa kịch bản; làm mã theo SPEC.md; ghi vào `PROGRESS.md` §Nghi sai trong tài liệu đã duyệt.
   - `FAIL (QĐ-n)`: vẫn không đạt sau khi đã làm đủ §8(b); ghi mã `QĐ-n`.
5. **Dùng thử như người dùng thật, lần cuối, trên toàn bộ hệ thống**: làm như bước 4 của §6 nhưng trên mọi hành trình người dùng của SPEC.md và mọi vai trò, sau khi các kịch bản đã chạy xong. Kịch bản kiểm từng tiêu chí; lượt này kiểm cái mà một người làm việc thật cả ngày với hệ thống sẽ gặp. Sửa điểm mức cao và mức vừa rồi chạy lại các kịch bản bị ảnh hưởng.
6. Phủ 100% nghĩa là **mọi dòng đã được chạy và có kết quả**. Mục tiêu là mọi dòng `PASS`; dòng thuộc ba loại sau không chặn kết thúc theo §8(a) nhưng phải nằm trong báo cáo cuối.

---

## §10. GATE TỰ KIỂM — chạy trước khi kết thúc bất kỳ lượt nào

Trả lời đủ 3 câu, sai câu nào thì quay lại làm tiếp:

1. Lần dừng này thuộc §8(a) (đủ bốn điều kiện, đã ghi `DONE`) hoặc §8(c) (đã ghi `BLOCKED`)? → Không → **tiếp tục làm**; vướng mắc thì xử lý theo §8(b).
2. `PROGRESS.md` đủ chi tiết để phiên mới resume không cần hỏi? → Chưa → cập nhật.
3. Full test suite đã chạy ở trạng thái hiện tại, và mỗi test không đạt đều có dòng `QĐ-n`? → Chưa → chạy; sửa, hoặc ghi quyết định theo §8(b).

---

## §11. DỰ ÁN CHIA MODULE

Áp dụng khi có `docs/spec/SYSTEM.md`.

- Mỗi lượt implement làm **một module**. Module đang làm và đường dẫn đặc tả của nó ghi ở dòng `Module:` ngay dưới dòng `STATUS:` của `PROGRESS.md`. Mọi chỗ tệp này viết `docs/spec/SPEC.md` nghĩa là đặc tả của module đó; `research.md` nằm cùng thư mục; kịch bản đã duyệt của module nằm ở `uat/approved/<mã>/`.
- `docs/spec/SYSTEM.md` áp dụng cho mọi module và **thắng** khi lệch với đặc tả module. Quy tắc chung `BR-SYS` và quy ước giao diện phải được làm giống nhau ở mọi module: dùng lại thành phần chung đã có, không viết bản thứ hai.
- Không sửa mã của module đã xong ngoài những gì mục "Giao diện với module khác" của đặc tả yêu cầu. Buộc phải sửa thêm thì ghi vào `PROGRESS.md` §Quyết định thay blocker.
- §6: ngoài kịch bản của milestone, chạy lại kịch bản của các module mà module này phụ thuộc hoặc chạm tới.
- §9: ngoài mọi dòng của module đang làm, chạy lại mọi dòng của các module đã xong (hồi quy). Dòng của module đã xong chuyển từ `PASS` sang không đạt là lỗi của lượt này: sửa mã, không sửa kịch bản.
- §8(a): HOÀN TẤT tính trên các task của module đang làm, các dòng UAT của module đó, và các dòng hồi quy của module đã xong.
