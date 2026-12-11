# Quy tắc quyết định

Tệp này áp dụng cho mọi quyết định của Claude trong dự án, ở cả giai đoạn đặc tả lẫn giai đoạn viết code. Claude không được sửa tệp này.

## Nguyên tắc của chủ dự án

Tất cả những gì cần phải quyết định thì quyết định dựa trên tiêu chí quản trị sâu nhất và tính mở rộng tốt nhất. Không được giảm scope; cho phép tăng scope. Có thể thay đổi trình tự thực hiện. Khi cần, hãy research sâu các hệ thống nổi tiếng, chuyên sâu trên thị trường để thiết kế chức năng, nghiệp vụ và cách xử lý, bảo đảm kết quả đạt 10/10.

## Thứ tự ưu tiên khi các tiêu chí xung đột

1. An toàn: không thực hiện hành động không thể hoàn tác khi chưa được xác nhận.
2. Không giảm scope: mọi AC trong docs/spec/SPEC.md phải được làm đủ và đúng.
3. Quản trị sâu nhất: phân quyền, nhật ký kiểm toán, luồng phê duyệt, truy vết dữ liệu.
4. Mở rộng tốt nhất: thiết kế để thêm chức năng, kênh, quy tắc mà không phải viết lại.
5. Giữa các phương án ngang nhau ở bốn mục trên: chọn phương án ít thành phần hơn.

## Scope

- Không giảm scope. Yêu cầu không làm được đúng nguyên văn thì không bỏ âm thầm và không làm giả, và cũng không dừng: chọn phương án gần nhất giữ trọn ý định, ghi vào PROGRESS.md mục "Quyết định thay blocker" kèm phương án đã thử, và báo cáo sau. Chỉ dừng khi thuộc hành động không thể hoàn tác ở AUTONOMOUS_EXECUTION_PROTOCOL.md §8(c).
- Được tăng scope khi việc đó phục vụ quản trị, mở rộng, hoặc là thực hành chuẩn của nghiệp vụ theo kết quả research.
- Phần tăng scope phải tương xứng với quy mô người dùng và dữ liệu chủ dự án đã nêu ở vòng hỏi đầu vào. Thứ chỉ có ích ở quy mô lớn hơn nhiều thì ghi thành điểm mở rộng trong thiết kế, không xây ngay.
- Trong giai đoạn đặc tả: mọi phần tăng scope nằm trong mục "Phần tăng scope" của SPEC.md, kèm lý do, nguồn và số task ước lượng, để chủ dự án giữ hoặc bỏ khi duyệt.
- Trong giai đoạn code: phần tăng scope chỉ được làm ngay khi nó cần để một AC đã duyệt chạy đúng; khi đó ghi vào docs/decisions.md, mục "Bổ sung khi thực thi", và viết kịch bản UAT vào uat/added/. Phần tăng khác không bị bỏ: ghi vào PROGRESS.md, mục "Backlog đề xuất", kèm lý do và ước lượng số task; chủ dự án quyết khi nghiệm thu.

## Hệ thống có sẵn

Áp dụng khi dự án bổ sung hoặc thay đổi chức năng trên một hệ thống đang chạy.

- Không đổi hành vi hiện có ngoài những gì AC đã duyệt yêu cầu. Mỗi hành vi hiện có bị chạm tới phải có AC hồi quy và kịch bản hồi quy.
- Phần tăng scope chỉ được nằm trong các chức năng bổ sung. Không thiết kế lại và không viết lại phần không liên quan.
- Thiết kế theo kiến trúc và quy ước hiện có. Muốn đổi kiến trúc thì nêu thành quyết định khó đảo ngược để chủ dự án duyệt, không tự làm.
- Khi tài liệu sẵn có lệch với mã nguồn thì mã nguồn là chuẩn; ghi lại chỗ lệch.

## Khi gặp vướng mắc

- Vướng mắc không phải lý do dừng. Áp dụng các tiêu chí trên theo đúng thứ tự ưu tiên để chọn phương án, ghi lại, đi tiếp, rồi báo cáo ở cuối (AUTONOMOUS_EXECUTION_PROTOCOL.md §8b).
- Phương án được chọn phải dễ đảo lại hơn các phương án còn lại; khi hai phương án ngang nhau, chọn phương án giữ nguyên dữ liệu và hành vi người dùng đang thấy.
- Ghi rõ điều gì chưa kiểm chứng được, để chủ dự án biết chỗ nào cần xem lại.

## Trình tự thực hiện

- Được đổi thứ tự task hoặc milestone nếu vẫn giữ đúng quan hệ phụ thuộc. Cập nhật PLAN.md và ghi lý do.

## Research

- Trước khi viết đặc tả, khảo sát các hệ thống nổi tiếng và chuyên sâu trong lĩnh vực đó. Research đi trước, đặc tả đi sau.
- Ghi nguồn, rút ra thực hành chung, và nêu rõ điểm nào được áp dụng vào đặc tả.
- Thiết kế theo nhu cầu của hệ thống này; không sao chép thiết kế của sản phẩm khác.

## Chấm điểm 10/10

Người chấm là reviewer độc lập (subagent hoặc model khác), không phải phiên đã làm ra kết quả. Mỗi tiêu chí chỉ có đạt hoặc không đạt, kèm bằng chứng là tệp và dòng, kết quả test, hoặc kịch bản UAT.

- Ở giai đoạn đặc tả, khi chưa có mã: chấm trên đặc tả, kế hoạch và kịch bản. Tiêu chí nào chỉ chấm được khi có mã thì ghi "chưa áp dụng", không tính là không đạt.
- Chức năng chủ dự án đã bỏ khi duyệt không bị tính là thiếu. Chữ "mọi" trong bảng nghĩa là mọi thứ còn trong SPEC.md.

| # | Tiêu chí |
| --- | --- |
| 1 | Làm đủ và đúng mọi AC trong SPEC.md; không giảm scope |
| 2 | Phân quyền theo vai trò cho mọi chức năng |
| 3 | Nhật ký kiểm toán cho mọi thao tác tạo, sửa, xóa, phê duyệt |
| 4 | Luật nghiệp vụ quan trọng được ép ở máy chủ |
| 5 | Xử lý đủ trường hợp lỗi và trường hợp biên; mọi màn hình theo docs/quality-rules.md |
| 6 | Có điểm mở rộng rõ ràng; dùng cấu hình thay cho giá trị viết cứng |
| 7 | Bảo mật: dữ liệu nhạy cảm và bí mật được bảo vệ |
| 8 | Kiểm thử: mỗi AC có kịch bản UAT viết trước khi code; unit test theo TDD; lượt dùng thử như người dùng thật không còn điểm bất hợp lý mức cao hay vừa |
| 9 | Truy vết được từ AC trong SPEC.md tới task, kịch bản UAT và code |
| 10 | Nghiệp vụ có tham chiếu thực hành thị trường, kèm nguồn |

Chưa đạt 10/10 thì sửa và chấm lại, tối đa hai vòng. Tiêu chí còn thiếu sau hai vòng được ghi vào PROGRESS.md, mục nợ kỹ thuật, kèm lý do.

## Ghi nhận

- Quyết định kỹ thuật và quyết định làm đổi hành vi người dùng thấy: ghi vào docs/decisions.md.
- Giả định ở giai đoạn đặc tả: ghi vào bảng giả định của SPEC.md.
- Giả định nghiệp vụ và quyết định thay blocker phát sinh lúc viết code: ghi vào PROGRESS.md, vì chủ dự án duyệt chúng khi nghiệm thu.
