# Backend SQL Server và đăng nhập

Web đã chuyển từ dữ liệu localStorage sang API cùng nguồn tại cổng 4173.
Database đang dùng: OCR_BaoHiem trên .\SQLEXPRESS (máy HIEN). Không sửa hoặc xóa bảng trong master.

## Chạy trên Windows

Yêu cầu Node.js 22 trở lên, Windows PowerShell 5.1 và SQL Server đang chạy.
Không cần npm install: backend dùng thư viện Node và .NET có sẵn trên Windows.

1. Sao chép .env.example thành .env nếu chưa có.
2. Chỉnh SQL_SERVER, SQL_DATABASE cho máy của nhóm.
3. Chạy node backend/setup.js một lần để tạo schema/dữ liệu mẫu nếu database mới, hoặc áp dụng migration 09 nếu đã có schema.
4. Mở .local-accounts.txt để lấy mật khẩu khởi tạo.
5. Chạy node server.js và mở http://127.0.0.1:4173/login/.

Kết nối dùng Windows Authentication của tiến trình backend, qua System.Data.SqlClient trong backend/sql.ps1.
Backend tái sử dụng tối đa hai tiến trình PowerShell cho mỗi cấu hình kết nối. Các tiến trình nhận yêu cầu JSON theo từng dòng và dùng connection pooling của SqlClient, tránh khởi động PowerShell cho mỗi truy vấn. Mỗi yêu cầu vẫn đóng kết nối logic sau khi xử lý để không giữ giao dịch dở dang cho yêu cầu tiếp theo. Worker nghỉ quá 30 giây được thu hồi và tạo lại khi cần; yêu cầu lỗi/gián đoạn không được tự chạy lại để tránh ghi trùng dữ liệu.
Nếu cần phương thức xác thực khác, cấu hình SQL_CONNECTION_STRING trong .env, tuyệt đối không đưa lên Git.
Phần ứng dụng chỉ truyền câu SQL do backend định nghĩa cùng tham số; không có API chạy SQL tùy ý.
Không cấu hình database ứng dụng là master.

Kiểm tra kết nối và tính độc lập giữa các yêu cầu: `node backend/db-test.js`. Bao gồm dữ liệu Unicode, nhiều tập kết quả, truy vấn đồng thời, rollback sau lỗi và phục hồi khi tiến trình bị dừng. Không cần cài thêm package để dùng cơ chế pooling này.

## Tài khoản mẫu

- demo.customer.a: Nguyễn Văn An, 7 hợp đồng mẫu.
- demo.customer.b: Lê Ngọc Linh, hợp đồng HD-DEMO-008.
- demo.staff: Nhân viên Demo, xem hồ sơ, chứng từ, nhật ký và gửi yêu cầu bổ sung.

Mật khẩu được sinh ngẫu nhiên khi chạy setup và lưu trong .local-accounts.txt trên máy quản trị.
SQL Server chỉ lưu chuỗi băm scrypt có salt. Setup chạy lại không đổi mật khẩu đã có.
Tệp mật khẩu và .env nằm trong .gitignore. Không chia sẻ cả tệp tài khoản cho người không có thẩm quyền.
Đăng xuất hủy phiên trên server; phiên có hạn 8 giờ. Cookie HttpOnly và SameSite=Strict.
Đăng nhập giới hạn số lần thử sai; API thay đổi dữ liệu kiểm tra Origin.

## Dữ liệu

- Hợp đồng và thành viên: đọc ins.Policy, ins.PolicyMember, ins.Person theo chủ sở hữu đăng nhập.
- Hồ sơ: giao dịch SQL ghi ins.Claim, ins.ClaimSubmission, ins.DocumentFile, ins.SubmissionDocument, ins.ClaimEvent.
- Mỗi lần gửi có PortalRequestId để retry không tạo trùng; bổ sung chỉ được phép khi PENDING_INFO và phiên bản còn đúng.
- Chứng từ gốc: thư mục data/uploads. SQL lưu metadata, SHA-256, chủ sở hữu và liên kết hồ sơ.
- Tệp mới chưa gắn hồ sơ: ins.PortalUpload. Giới hạn 20 MB/tệp, 5 tệp/loại khi gửi, tối đa 75 tệp chưa gửi/tài khoản.
- Bản nháp chưa gửi: sessionStorage theo UserId, không phải bản nháp trên SQL và không chia sẻ giữa các máy.
- Thông báo: đọc ins.NotificationOutbox; đánh dấu đã đọc qua API.
- Migration 09 cho phép ClaimAmount=NULL vì khách hàng đã bỏ trường tổng tiền. Không gán 0 hoặc suy đoán số tiền.

Hồ sơ cũ trong localStorage/IndexedDB không tự động nhập vào SQL. Chúng vẫn ở trình duyệt cũ.
Sao lưu cả database và data/uploads để khôi phục được hồ sơ cùng ảnh gốc.

## Phạm vi hiện tại

Đăng nhập, đọc hợp đồng, gửi hồ sơ/ảnh, lịch sử, kiểm soát chủ sở hữu và đăng xuất đã hoạt động với SQL Server.
Màn nhân viên có giao diện 4 hàng đợi mới, xem tệp gốc, đối chiếu, nhật ký và gửi yêu cầu bổ sung qua SQL. Xem staff/README.md.
Yêu cầu bổ sung do nhân viên đã kết nối thông báo Portal và giữ lịch sử SQL. OCR tiếng Việt/Anh đã hoạt động với ảnh điện thoại JPG/PNG/HEIC, PDF và XML. Rules Engine, duyệt điều kiện/từ chối, chi trả và SMS/email chưa được triển khai. Xem ../ocr/README.md.
Không có đăng ký công khai, quên mật khẩu tự động hoặc MFA.

Server mặc định chỉ nghe 127.0.0.1. Để làm việc qua mạng, cần triển khai có HTTPS, đặt PUBLIC_ORIGIN,
COOKIE_SECURE=true, cấu hình quyền SQL tối thiểu và mạng riêng. Cấu hình TrustServerCertificate hiện dành cho SQL Express cục bộ.
Không mở cổng SQL trực tiếp ra Internet.

## Kiểm thử

node backend/integration-test.js chạy kiểm thử tích hợp với tài khoản và chứng từ mẫu trên máy này.
Script tạo hồ sơ thử riêng rồi xóa đúng các hồ sơ/tệp nó tạo; không xóa hồ sơ khác.
Script cần .local-accounts.txt và bộ ảnh trong test-data/chung-tu-ngoai-tru.
Các kiểm tra gồm đăng nhập, phân quyền hai khách hàng, quyền nhân viên, tải tệp, ngày và chứng từ bắt buộc,
lưu SQL, giữ số 0 đầu tài khoản, idempotency, chặn nguồn khác và hủy phiên.

Migration và seed được chạy tường minh bởi setup; khởi động web không tự thay đổi schema hoặc reset dữ liệu.
