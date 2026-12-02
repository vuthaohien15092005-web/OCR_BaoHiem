# Bộ kiểm OCR nội bộ

Đặt chứng từ và `truth.csv` trong thư mục này. Sao chép `truth.template.csv` thành `truth.csv` và lưu CSV dưới dạng UTF-8. Thư mục này được Git bỏ qua, ngoại trừ hướng dẫn và mẫu cột.

- Mỗi dòng là một trang đã được đối chiếu với chứng từ gốc. `case_id` là mã nội bộ của hồ sơ. `file` là đường dẫn tương đối trong thư mục này. `page` bắt đầu từ 1.
- Dùng `dev` để phát triển và giữ `test` cho lần đo cuối. Mọi trang và chứng từ của một hồ sơ thuộc cùng một tập.
- Dùng mã loại `INVOICE`, `COST_STATEMENT`, `PRESCRIPTION` hoặc `DISCHARGE_SUMMARY` cho `doc_type`.
- Giữ mã hóa đơn, mã số thuế, mẫu số và ký hiệu ở dạng chuỗi, kể cả số 0 đầu. Ghi ngày `YYYY-MM-DD` và số tiền bằng chữ số, dùng dấu chấm nếu có phần thập phân và bỏ dấu phân nhóm hàng nghìn.
- `field_status` là một đối tượng JSON có đủ bảy trường. Điền đáp án khi `present`. Để ô đáp án trống khi trường `absent` hoặc `unreadable`. `verified_by` là mã người đã đối chiếu.

Ví dụ đối tượng `field_status`. Khi nhập vào CSV, đặt toàn bộ đối tượng trong một ô và để công cụ CSV xử lý dấu nháy kép.

```json
{"INVOICE_NUMBER":"present","SELLER_TAX_CODE":"present","TEMPLATE_NUMBER":"absent","SERIES":"unreadable","INVOICE_DATE":"present","TOTAL_AMOUNT":"present","PATIENT_NAME":"present"}
```

Chạy từ thư mục gốc dự án bằng môi trường Python và bộ model OCR cục bộ đã thiết lập.

```powershell
.venv\Scripts\python.exe ocr/benchmark.py
.venv\Scripts\python.exe ocr/benchmark.py --split test
```

Báo cáo in theo từng tập và lưu `report.json` cùng `report.md` trong `out/benchmark/<timestamp>/`. Mẫu số gồm các trường `present` và `absent`, kể cả trường gặp lỗi chạy. Nếu đáp án là `absent`, OCR được tính đúng khi không trả giá trị. Trường có đáp án `unreadable` được thống kê riêng. `PATIENT_NAME` giữ dấu khi chấm chính và có thêm kết quả bỏ dấu để chẩn đoán. Báo cáo chứa số liệu tổng hợp. Lỗi chạy chỉ ghi tập, số dòng CSV và loại lỗi.
