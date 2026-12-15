# Quy tắc hợp lý — điều người dùng thật trông đợi

Tệp này liệt kê những điều một người dùng thật coi là hiển nhiên, dù không ai viết thành tiêu chí chấp nhận. Mọi màn hình và mọi luồng phải theo. Tệp được dùng ở ba chỗ: khi viết đặc tả, khi viết và chạy kịch bản UAT, và khi dùng thử như người dùng thật.

Claude được **thêm** quy tắc vào mục "Bài học" ở cuối tệp. Claude không được xóa, sửa nhẹ đi hoặc đánh dấu "không áp dụng" một quy tắc; quy tắc nào không hợp với hệ thống này thì nêu trong đặc tả kèm lý do để chủ dự án duyệt.

Mức khi vi phạm: **cao** = người dùng làm sai việc, mất dữ liệu, hoặc không làm tiếp được; **vừa** = người dùng làm được nhưng phải đoán, làm lại hoặc đi vòng; **thấp** = khó chịu, không ảnh hưởng kết quả.

## A. Phản hồi sau mỗi thao tác

- QR-01. Sau khi bấm một nút làm thay đổi dữ liệu, người dùng thấy ngay việc đó đã thành công hay thất bại, bằng chữ, tại chỗ họ đang nhìn.
- QR-02. Thứ vừa tạo hoặc vừa sửa hiện ra ngay ở nơi người dùng tìm nó (danh sách, chi tiết), không phải tải lại trang mới thấy.
- QR-03. Trong lúc hệ thống đang xử lý, nút vừa bấm bị vô hiệu và có dấu hiệu đang chạy; bấm hai lần không tạo hai bản ghi.
- QR-04. Thao tác không hoàn tác được (xóa, gửi, duyệt, hủy) có bước xác nhận nêu rõ sẽ xảy ra gì với thứ gì.
- QR-05. Thông báo lỗi nói điều gì sai và người dùng phải làm gì tiếp; không hiện mã lỗi trần, tên trường kỹ thuật hay thông báo tiếng Anh của thư viện.

## B. Số liệu và dữ liệu nhất quán

- QR-06. Cùng một con số (số dư, tổng tiền, số lượng, trạng thái) hiện giống nhau ở mọi màn hình, báo cáo và tệp xuất ra.
- QR-07. Tổng trên màn hình bằng đúng tổng các dòng đang hiện; đổi bộ lọc thì tổng đổi theo.
- QR-08. Sau một thao tác, mọi nơi liên quan đều phản ánh trạng thái mới: danh sách, bộ đếm, thông báo, màn hình của vai trò khác.
- QR-09. Người dùng không phải nhập lại thứ hệ thống đã biết (thông tin của chính họ, lựa chọn ở bước trước, giá trị suy ra được).
- QR-10. Giá trị mặc định là giá trị người dùng hay chọn nhất; ngày mặc định hợp lý so với hôm nay.
- QR-11. Dữ liệu người dùng nhập được giữ lại khi biểu mẫu báo lỗi hoặc khi họ quay lại sửa.

## C. Luồng và điều hướng

- QR-12. Mọi màn hình có đường tới bằng cách bấm từ màn hình chính, và có đường về; không màn hình nào chỉ mở được bằng cách gõ địa chỉ.
- QR-13. Làm xong một việc, hệ thống đưa người dùng tới nơi hợp lý kế tiếp, không để họ đứng ở một biểu mẫu trống.
- QR-14. Từ một dòng trong danh sách hay một thông báo, bấm vào thì tới đúng bản ghi đó.
- QR-15. Nút quay lại của trình duyệt và việc tải lại trang không làm mất việc đang làm dở, không gửi lại thao tác đã gửi.
- QR-16. Việc cần người khác làm tiếp (duyệt, xử lý) thì người đó thấy nó ở ngay màn hình đầu tiên của họ, kèm số lượng đang chờ.
- QR-17. Mọi nút và liên kết đang hiện đều làm đúng việc ghi trên nó. Chức năng chưa có thì không hiện nút.

## D. Biểu mẫu và nhập liệu

- QR-18. Trường bắt buộc được đánh dấu trước khi người dùng bấm gửi; lỗi hiện cạnh đúng trường sai.
- QR-19. Hệ thống chặn dữ liệu vô lý ngay lúc nhập: ngày kết thúc trước ngày bắt đầu, số âm ở chỗ không thể âm, vượt hạn mức, trùng bản ghi đã có.
- QR-20. Ô chọn chỉ liệt kê lựa chọn hợp lệ với người dùng và ngữ cảnh hiện tại; danh sách dài có ô tìm.
- QR-21. Người dùng thấy trước hệ quả của việc sắp làm khi nó có số liệu (sẽ trừ bao nhiêu, còn lại bao nhiêu, ai sẽ nhận).

## E. Danh sách, tìm kiếm, lọc

- QR-22. Danh sách sắp xếp mặc định theo thứ người dùng cần xem trước (mới nhất, cần xử lý nhất).
- QR-23. Tìm kiếm ra kết quả với cách người dùng thật gõ: không dấu, viết thường, gõ một phần tên.
- QR-24. Bộ lọc và trang đang xem được giữ khi mở một dòng rồi quay lại.
- QR-25. Danh sách vài trăm dòng vẫn dùng được: có phân trang hoặc cuộn, tiêu đề cột không trôi mất, không treo trình duyệt.

## F. Trạng thái rỗng, lỗi, quyền

- QR-26. Màn hình chưa có dữ liệu nói rõ vì sao trống và người dùng làm gì để có dữ liệu; "chưa có gì", "không tìm thấy" và "không có quyền xem" là ba thông báo khác nhau.
- QR-27. Người dùng không thấy nút cho việc họ không có quyền làm; nếu vẫn tới được thì hệ thống từ chối bằng lời giải thích, không phải trang lỗi.
- QR-28. Mất kết nối hoặc hết phiên đăng nhập thì người dùng được báo và được đưa về đúng chỗ đang làm sau khi đăng nhập lại.

## G. Chữ, định dạng, thời gian

- QR-29. Cùng một khái niệm dùng một tên ở mọi màn hình; nhãn nút là động từ nói rõ việc sẽ làm.
- QR-30. Ngày, giờ, số và tiền hiện theo một định dạng thống nhất của người dùng; giờ đúng múi giờ của họ.
- QR-31. Chữ không bị cắt, tràn hay đè lên nhau với tên dài, tiếng Việt có dấu, và ở chiều rộng màn hình người dùng thật dùng.
- QR-32. Trạng thái của bản ghi hiện bằng chữ người dùng hiểu, không phải mã nội bộ.

## H. Dữ liệu thực tế

- QR-33. Hệ thống được dùng thử với dữ liệu giống thật: đủ nhiều, có bản ghi cũ, có bản ghi ở mọi trạng thái, có tên dài và ký tự có dấu. Dữ liệu mẫu ba dòng sạch sẽ không chứng minh được gì.
- QR-34. Một việc bắt đầu hôm nay và kết thúc hôm khác, tháng khác, năm khác vẫn đúng: qua nửa đêm, qua cuối tháng, qua cuối năm.

## Bài học từ những lần chủ dự án tự dùng thử

Mỗi điểm bất hợp lý chủ dự án tìm ra mà kiểm thử đã bỏ sót được ghi ở đây, kèm quy tắc tổng quát rút ra. Quy tắc mới đánh số tiếp từ QR-35 và áp dụng cho mọi màn hình, mọi module về sau.

| Ngày | Điểm bất hợp lý chủ dự án gặp | Vì sao kiểm thử không bắt được | Quy tắc rút ra | Số màn hình khác cũng mắc |
| --- | --- | --- | --- | --- |
