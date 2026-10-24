# Bộ thiết kế database ClaimDesk

Đọc `Thiet-ke-co-so-du-lieu.md` trước, rồi xem chi tiết cột trong `Tu-dien-du-lieu.md`.

## Các tệp

- `00_create_database_optional.sql`: tạo database nếu chưa tồn tại; tùy chọn.
- `01_schema.sql`: 34 bảng, khóa và chỉ mục; chọn database rỗng trước khi chạy.
- `02_seed.sql`: sáu mã ICD-10 thật và cấu hình bảo hiểm mô phỏng theo tài liệu PDF.
- `03_workflow.sql`: hai view và bốn procedure phân luồng, quyết định, xác định tiền, Mock Bank.
- `04_smoke_test_rollback.sql`: kiểm thử trong transaction rồi rollback dữ liệu thử.
- `05_upgrade_icd10_catalog.sql`: chỉ dùng nếu đã cài seed V1 cũ, tạo ruleset ICD-10 V2 và giữ lịch sử.
- `06_test_icd10_catalog.sql`: kiểm tra sáu mã ICD-10, ánh xạ nhóm và mốc thời gian chờ.
- `Danh-muc-ICD10-demo.md`: sáu mã, nhóm bảo hiểm mô phỏng, luồng tra cứu và nguồn đối chiếu NHS.
- `ERD-day-du.mmd`: sơ đồ Mermaid đầy đủ các bảng và đường liên kết FK. Bội số và tính nullable chi tiết xem DDL; sơ đồ dùng ký hiệu 1–n khái quát.
- `Tu-dien-du-lieu.md`: từ điển cột và ràng buộc.
- `Thiet-ke-co-so-du-lieu.md`: giải thích quan hệ, trạng thái, ưu tiên, luồng ghi và giới hạn.

## Trạng thái bàn giao

Đây là thiết kế và script cài đặt, chưa áp dụng vào database nghiệp vụ hay giao diện. Đã chạy kiểm thử trong database tạm riêng trên SQL Server Express, sau đó xóa database tạm. Không sửa database đã có của người dùng.

Chỉ có Nội trú/Ngoại trú. Danh mục ICD-10 dùng sáu mã thật, còn phân nhóm thông thường/đặc biệt/loại trừ là cấu hình bảo hiểm mô phỏng của đồ án. Mock API thuế và Mock Bank phục vụ đồ án. Không có API chuyển tiền thật. Những ngưỡng hoặc quy tắc tài chính chưa được PDF quy định được ghi rõ trong tài liệu thiết kế, không tự thêm thành điều kiện từ chối.
