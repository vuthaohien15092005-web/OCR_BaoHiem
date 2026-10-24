# Cổng khách hàng ClaimDesk

Mở http://127.0.0.1:4173/login/ và đăng nhập bằng tài khoản khách hàng.

- demo.customer.a: Nguyễn Văn An; đọc 7 hợp đồng mẫu từ SQL Server.
- demo.customer.b: Lê Ngọc Linh; chỉ đọc hợp đồng HD-DEMO-008.
- Mật khẩu khởi tạo nằm trong .local-accounts.txt tại thư mục gốc project.

Hợp đồng, hồ sơ đã gửi và metadata chứng từ được lưu ở SQL Server.
Ảnh/PDF/XML gốc được lưu trong data/uploads trên máy chủ.
Chỉ bản nháp chưa gửi được lưu trong sessionStorage theo tài khoản.

Ngoại trú cần hóa đơn, bảng kê và đơn thuốc; Nội trú cần hóa đơn, bảng kê và giấy ra viện.
Không có trường tổng tiền yêu cầu bồi thường. Chờ OCR/nhân viên xác định từ chứng từ.

OCR ảnh điện thoại đã hoạt động; hồ sơ mới tự xếp hàng đọc trên máy chủ. Rules Engine, SMS/email và chi trả chưa hoạt động.
Hồ sơ cũ trong trình duyệt không tự nhập vào SQL.
Xem ../backend/README.md để thiết lập và kiểm thử.
