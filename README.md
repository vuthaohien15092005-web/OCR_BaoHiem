# ClaimDesk — OCR hồ sơ bồi thường bảo hiểm sức khỏe

Ứng dụng web có giao diện khách hàng và nhân viên, dùng SQL Server để lưu hồ sơ, hợp đồng mẫu, chứng từ và lịch sử xử lý.

## Chức năng

- Đăng nhập và phân quyền; khách hàng xem hợp đồng, gửi hồ sơ nội trú/ngoại trú và bổ sung chứng từ.
- OCR tiếng Việt/tiếng Anh chạy cục bộ bằng Tesseract; hỗ trợ ảnh điện thoại, PDF và hóa đơn XML.
- Kiểm tra loại chứng từ, dữ liệu thiết yếu, đối chiếu lời khai/chứng từ/hợp đồng và phát hiện hóa đơn trùng.
- API xác minh hóa đơn mô phỏng; bộ quy tắc có phiên bản và lý do phân luồng.
- Nhân viên yêu cầu bổ sung, từ chối hoặc phê duyệt điều kiện; khách nhận thông báo và theo dõi lịch sử.
- Chi trả từng phần: nhân viên phân loại từng dòng chi phí (được chi trả / loại trừ / cần làm rõ), chi trả đợt 1 ngay; khách bổ sung chứng từ, nhân viên chi trả đợt 2. Quyền lợi = min(80% chi phí được chi trả, hạn mức mỗi lần khám, hạn mức năm còn lại). Thanh toán là mô phỏng.

## Cài đặt trên Windows

Yêu cầu: Git, Node.js 22+, Python 3.12 64-bit, Windows PowerShell và SQL Server/SQL Server Express dùng Windows Authentication.

1. Clone repository và mở terminal tại thư mục dự án.
2. Sao chép cấu hình: `Copy-Item .env.example .env`. Sửa SQL_SERVER và SQL_DATABASE cho máy của bạn; dùng database riêng, không dùng master.
3. Tạo môi trường OCR: `python -m venv .venv`.
4. Cài thư viện Python: `.venv\Scripts\python.exe -m pip install --only-binary=:all: -r ocr/requirements.txt`.
5. Tải mô hình: `.venv\Scripts\python.exe ocr/setup_models.py`.
6. Tạo database, áp dụng migration và dữ liệu mẫu: `node backend/setup.js`.
7. Tài khoản demo: `demo.customer.a`, `demo.customer.b` (khách) và `demo.staff` (nhân viên), mật khẩu chung `123456`. Đây là bản demo, không dùng cho hệ thống thật.
8. Đăng ký hóa đơn demo: `node demo-files/seed-demo.js`.
9. Chạy `node server.js`, rồi mở http://127.0.0.1:4173/login/.

## Demo nhanh

- Trang: `/login/` (đăng nhập), `/customer/#new` (gửi hồ sơ), `/customer/#history` (hồ sơ của tôi), `/staff/` (hàng đợi nhân viên).
- Tài khoản: `demo.customer.a` (khách), `demo.staff` (nhân viên); mật khẩu `123456`.
- Chứng từ và 5 kịch bản demo: [demo-files/README.md](demo-files/README.md). OCR mất khoảng 1 phút mỗi hồ sơ.

Backend sử dụng các module Node.js có sẵn; không cần cài package Node bổ sung. SQL Server phải đang chạy và tài khoản Windows hiện tại có quyền tạo/truy cập database. Không chạy lại 01_schema.sql trên database đã có bảng.

## Kiểm thử

- `node backend/rules-test.js`: kiểm tra logic quy tắc, không cần SQL Server.
- `.venv\Scripts\python.exe ocr/test_extraction.py`: kiểm tra trích xuất trường.
- `node backend/integration-test.js`: kiểm thử luồng web với SQL Server và server đang chạy.
- `node backend/rules-integration-test.js`: kiểm thử lưu kết quả quy tắc trên SQL Server.
- `node backend/decisions-integration-test.js`: kiểm thử quyết định của nhân viên.
- `node backend/benefit-test.js`, `node backend/settlement-integration-test.js`: kiểm thử tính quyền lợi và chi trả hai đợt.
- `node backend/ocr-integration-test.js`: kiểm thử OCR với server đang chạy.

Các script tích hợp tạo và dọn dữ liệu thử riêng. Chỉ chạy trên database phát triển/demo.

## Dữ liệu và làm việc nhóm

GitHub lưu mã nguồn, các script SQL, chứng từ giả lập trong test-data/chung-tu-ngoai-tru và bộ demo trong demo-files. Database đang chạy, chứng từ khách tải lên, tài khoản/mật khẩu, cấu hình .env, môi trường Python và mô hình OCR không được đưa lên Git.

Mỗi thành viên tạo .env và database riêng theo các bước trên, hoặc nhóm cấu hình một SQL Server dùng chung. Không commit mật khẩu và dữ liệu khách hàng. Bộ mẫu dựa trên chứng từ cá nhân được giữ ngoài repository.

## Tài liệu

- [Backend và API](backend/README.md)
- [OCR](ocr/README.md)
- [Bộ quy tắc](backend/RULES.md)
- [Giao diện nhân viên](staff/README.md)
- [Thiết kế cơ sở dữ liệu](database-design/README.md)

Dự án dùng hợp đồng, phân nhóm bệnh và API hóa đơn mô phỏng phục vụ đồ án. Chưa kết nối cơ quan thuế hoặc thanh toán thực tế. Khả năng OCR phụ thuộc chất lượng ảnh; không dùng điểm OCR để tự quyết định bảo hiểm.
