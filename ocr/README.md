# OCR chứng từ và ảnh điện thoại

Đã tích hợp Tesseract 5.5.3 qua tesserocr, mô hình tiếng Việt + tiếng Anh tessdata_best.
OpenCV xử lý phối cảnh, xoay trang, nghiêng nhẹ, nền không đều và tương phản trước khi đọc.
Mọi xử lý chứng từ chạy cục bộ; không có API gửi ảnh sang dịch vụ bên ngoài.

## Sử dụng

Khách hàng gửi hồ sơ như trước. Backend tự xếp hàng OCR sau khi nhận hồ sơ.
Hồ sơ có sẵn ở trạng thái SUBMITTED cũng được kiểm tra và xếp hàng khi server khởi động.
Nhân viên mở hồ sơ → Kết quả OCR để xem từng tệp, trường nhận dạng, điểm engine và văn bản gốc.
Nút Đọc chứng từ OCR / Đọc lại OCR cho phép chạy thủ công.

Đọc được các trường tùy nội dung thực sự có trên tài liệu:

- Tên bệnh nhân, mã định danh, ngày khám/nhập viện/xuất viện, ngày kê đơn.
- Chẩn đoán và mã ICD-10 khi được in rõ trên chứng từ.
- Số hóa đơn (giữ số 0 ở đầu), mẫu số, ký hiệu, ngày hóa đơn, MST, tên bên bán và mã tra cứu.
- Tổng tiền và một số dòng bảng kê có cấu trúc rõ; các bảng khác vẫn giữ trong văn bản OCR.

Các nhãn được nhận dạng từ chữ trên chứng từ; bộ đọc không nhận lời khai, thông tin hợp đồng hoặc dữ liệu kỳ vọng làm đầu vào.
Trường thiếu không được suy đoán. Điểm OCR thấp không tạo nhãn cần kiểm tra và không tham gia phân luồng. Các rule kiểm tra dữ liệu thiếu, xung đột và sai lệch giữa chứng từ.
Điểm tin cậy của Tesseract không phải tỷ lệ độ chính xác đã được kiểm chứng.

## Ảnh chụp điện thoại

Hỗ trợ JPG/JPEG, PNG, HEIC/HEIF, tệp PDF và hóa đơn XML.
Ảnh được xoay theo EXIF, kiểm tra chiều chữ, hiệu chỉnh trang giấy nếu phát hiện đủ biên và làm phẳng nền thiếu sáng.
Tệp gốc không bị ghi đè. HEIC được đổi sang JPEG chỉ khi xem trước; tải xuống vẫn trả tệp HEIC gốc.
Màn khách hàng có nút Chụp ảnh bằng điện thoại dùng trình chọn camera của thiết bị.

Ảnh cần đủ 4 góc, lấy nét rõ, tránh chói và che chữ; nên chụp từng trang riêng, giữ bản gốc.
Không thể khôi phục chắc chắn chữ đã bị nhòe nặng, lóa trắng hoặc bị cắt mất.
Chữ viết tay và bố cục bệnh viện bất kỳ chưa được bảo đảm; cần thử bằng chứng từ thực tế đã ẩn thông tin trước khi đánh giá chất lượng.
Web hiện vẫn nghe 127.0.0.1: ảnh điện thoại có thể chép sang máy để tải lên.
Muốn dùng trực tiếp trên điện thoại, cần triển khai web qua mạng/HTTPS riêng; tính năng OCR không tự mở cổng mạng.

## Cài đặt trên máy khác

Yêu cầu Python 3.12 64-bit có venv/pip, Node.js 22+, SQL Server.

1. Tại thư mục project chạy python -m venv .venv
2. Chạy .venv\Scripts\python.exe -m pip install --only-binary=:all: -r ocr/requirements.txt
3. Chạy .venv\Scripts\python.exe ocr/setup_models.py
4. Chạy node backend/setup.js để áp dụng migration 10_ocr_jobs.sql và 11_rules_engine.sql (không chạy lại schema trên database đã có bảng).
5. Chạy node server.js

Trên máy hiện tại đã cài và tải đủ mô hình.
OCR_PYTHON có thể chỉ định Python khác trong .env. Mặc định dùng Python trong .venv của project.
OCR_AUTO=false tắt tự xếp hàng; nhân viên vẫn có thể chạy thủ công.
Tệp mô hình được tải từ commit cố định, ghi SHA-256 vào ocr/models/manifest.json.
.venv và mô hình không đưa lên Git; mỗi thành viên chạy bước cài đặt trên máy mình.

## SQL và hàng đợi

- OcrJob: hàng đợi bền vững, một job cho mỗi bản gửi; chống xếp trùng và có lease để khôi phục sau gián đoạn.
- ExtractionRun: mỗi lần đọc mỗi tệp là một bản ghi riêng, ghi engine thực tế, phiên bản, lỗi, thời gian, văn bản gốc và JSON.
- ExtractedField: raw/normalized, trang, điểm tin cậy, READ/LOW_CONFIDENCE/MISSING/INVALID và tọa độ.
- ExtractedLineItem: dòng bảng kê đọc được khi cấu trúc và phép tính rõ.
- ClaimEvent: lưu sự kiện OCR_COMPLETED, không tạo kết quả quy tắc giả.

Tọa độ OCR thuộc ảnh sau tiền xử lý, chưa được vẽ chồng lên ảnh gốc.
Một worker đọc tuần tự; mỗi tệp giới hạn 180 giây, tối đa 10 trang PDF, 20 MB/tệp.
JPEG/PNG/HEIC giới hạn 45 triệu pixel; quá giới hạn cần giảm dung lượng/độ phân giải có kiểm soát.
PDF có lớp chữ được đọc trực tiếp; PDF scan được raster hóa và OCR.
XML được phân tích cấu trúc, không coi tên người mua mặc định là tên bệnh nhân.
PDF_TEXT và XML_PARSER không gán điểm tin cậy OCR giả.

Job thất bại một phần vẫn giữ kết quả tệp đọc được. Chứng từ trắng/không có đủ chữ được ghi lỗi rõ ràng.
Hồ sơ hoàn thành OCR chuyển chờ thẩm định; không tự duyệt, từ chối, xác nhận phạm vi bảo hiểm hay chuyển tiền.
Rules Engine nghiệp vụ, sửa tay OCR và luồng chi trả chưa được triển khai.

## Kiểm thử

ocr/test_phone.py tạo ảnh thử từ chứng từ mô phỏng, gồm xoay 90/180 độ, EXIF, phối cảnh + thiếu sáng + JPEG, HEIC, PDF scan/PDF text/XML và trang trắng/mờ.
Đây là stress test bằng biến đổi ảnh, không phải đánh giá trên ảnh chụp từ nhiều điện thoại thực.
backend/ocr-integration-test.js kiểm tra tải ảnh, quyền truy cập, preview HEIC, hàng đợi, ghi SQL và xử lý tệp đọc thất bại.
Các script tích hợp chỉ dọn hồ sơ và tệp do chính chúng tạo; không xóa hồ sơ của người dùng.

## Nguồn kỹ thuật

- https://tesseract-ocr.github.io/tessdoc/ImproveQuality.html
- https://github.com/tesseract-ocr/tessdata_best
- https://github.com/sirfz/tesserocr
- https://pypi.org/project/tesserocr/

Không cam kết tỷ lệ nhận dạng cho mọi bệnh viện hoặc mọi chất lượng ảnh.

## Cải thiện nhận dạng tiếng Việt phiên bản OCR 1.1

Tăng phóng lớn ảnh nguồn nhỏ tối đa 3 lần; thêm lượt đọc vie với bố cục khối văn bản để nhận họ tên, độc lập với lượt vie+eng dùng cho khóa hóa đơn và số tiền. Lượt đọc tiếng Việt dùng ảnh xám chưa tăng nét để giữ nét dấu. Không dùng lời khai, dữ liệu hợp đồng hoặc danh sách họ tên để sửa kết quả. Văn bản cả hai lượt đọc được giữ trong kết quả gốc để đối chiếu.

Parser 1.3 tách tên khỏi cột tuổi, nhận biến thể nhãn chẩn đoán do OCR, lấy ngày kê đơn dạng Ngày ... Tháng ... Năm ... ở cuối trang, phân biệt ngày tái khám và ngày sinh. OCR giữ nguyên tên đã đọc; bộ rule đối chiếu tên bằng cách bỏ dấu theo yêu cầu mới, chuẩn hóa hoa/thường và khoảng trắng.

Kiểm tra parser: .venv\Scripts\python.exe ocr/test_extraction.py . Ảnh đơn thuốc 456x638 có thể còn mất dấu; thử nghiệm mẫu gốc vẫn đọc TRÀN thay vì TRẦN, không được coi đó là khớp hợp đồng. Ba PNG mô phỏng độ phân giải cao đã đọc đúng tên có dấu. Dùng Đọc lại OCR để cập nhật hồ sơ đã đọc bằng engine cũ.
