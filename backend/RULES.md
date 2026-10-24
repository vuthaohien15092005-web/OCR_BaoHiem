# Bộ đối chiếu chứng từ

Backend dùng phiên bản DEMO_RULES_V6_DOCUMENTS. Chạy node backend/setup.js khi cập nhật để áp dụng các migration đến 14_document_completeness.sql. Migration giữ các phiên bản và kết quả cũ.

OCR hoàn tất sẽ tự chạy bộ quy tắc. Màn nhân viên có nút **Đối chiếu quy tắc** để chạy lại mà không phải đọc lại ảnh. Mỗi lần chạy lưu EvaluationRun mới, đầu vào, phiên bản quy tắc, tệp và lần trích xuất đã dùng, kết quả từng rule, so sánh, snapshot hóa đơn và kết quả tra cứu mô phỏng.

## Các phép kiểm tra

- 1.1–1.3: trạng thái hợp đồng tại ngày sự kiện, thành viên và định danh, thời hạn hợp đồng và quyền lợi thành viên.
- 2.1–2.2: nhóm ICD-10 đã cấu hình, thời gian chờ 30/365 ngày từ ngày bắt đầu bảo hiểm tương ứng. Không tự coi mã chưa cấu hình là bệnh thông thường.
- 2.3: danh mục loại trừ demo. Trường hợp có thông tin tai nạn cần nhân viên xác minh ngoại lệ.
- 2.4: cảnh báo bệnh mạn tính chưa có mã tương ứng trong khai báo y tế khi tham gia. Đây là tín hiệu cần xác minh, không phải kết luận bệnh có sẵn hay gian lận.
- 4.0: đủ hóa đơn, bảng kê và đơn thuốc (ngoại trú) hoặc giấy ra viện (nội trú).
- 4.1: so đúng bốn khóa mẫu số, ký hiệu, số hóa đơn, mã số thuế; giữ số 0 đầu. Hóa đơn thuộc hồ sơ khác đã PAID đưa vào AUTO_REJECTED để nhân viên xác nhận. Hóa đơn thuộc hồ sơ khác đang xử lý chỉ chuyển MANUAL_REVIEW. Bỏ qua cùng ClaimId, kể cả bổ sung; bỏ qua hồ sơ REJECTED và DRAFT. Chỉ dùng bộ chứng từ hiện tại và kết quả trích xuất mới nhất.
- 4.2: tra bảng hóa đơn giả lập, lưu rõ nguồn MOCK.
- 4.3: không đọc được chứng từ thì yêu cầu bổ sung; so tên bệnh nhân/định danh với hợp đồng; tổng hóa đơn bằng tổng bảng kê với dung sai 0 VND; ngày khai báo khớp ngày khám/nhập viện/xuất viện trên chứng từ; ngày hóa đơn không trước ngày khám/nhập viện. Tên được bỏ dấu tiếng Việt, Đ/đ thành D/d, không phân biệt hoa/thường và chuẩn hóa khoảng trắng. Chỉ đạt nếu toàn bộ tên trùng sau chuẩn hóa, không đảo thứ tự từ hoặc so khớp gần đúng. Mã định danh vẫn đối chiếu như trước.

Điểm OCR chỉ là số tham khảo. Điểm thấp không tạo nhãn “Cần kiểm tra” và không ảnh hưởng kết quả rule. Trường thiếu, không hợp lệ hoặc có các giá trị OCR mâu thuẫn không được coi là khớp. Thiếu dữ liệu kiểm tra trả UNKNOWN để nhân viên xử lý.

Từ V5, kiểm tra ngày có hai kết quả độc lập: R4_3_EVENT_DATE đối chiếu ngày khai báo với chứng từ (kèm ngày xuất viện với nội trú); R4_3_DATE chỉ so ngày hóa đơn với ngày khám/nhập viện trên chứng từ y tế. Lệch ngày khai báo không làm sai kết quả thứ hai. Mỗi kiểm tra trả PASS/FAIL/UNKNOWN riêng và các lỗi đều chuyển thẩm định. Đánh giá cũ giữ nguyên; dùng Đối chiếu quy tắc để tạo kết quả theo V5.

## Đúng chứng từ và đủ dữ liệu (V6)

- Trình duyệt tính SHA-256 để chặn cùng nội dung ở các mục khác nhau, kể cả đổi tên. Backend kiểm tra lại các tệp được chọn trong giao dịch nộp/bổ sung; không chỉ dựa vào trình duyệt. Không so với tất cả tệp cũ của khách để tránh chặn nhầm hồ sơ khác.
- R4_0_TYPE: nhận diện tiêu đề rõ ràng từ văn bản OCR và so với mục tải lên; tệp trùng nội dung giữa các loại trong hồ sơ cũ cũng vi phạm. Không nhận diện được tiêu đề chưa đủ để kết luận sai loại. Kiểm tra tiêu đề là heuristic, chưa phải mô hình phân loại chứng từ.
- R4_0_FIELDS: thiếu trường thiết yếu chuyển PENDING_INFO. Kiểm tra theo nhóm chứng từ để hỗ trợ nhiều trang: hóa đơn cần mã số thuế, mẫu số, ký hiệu, số hóa đơn, ngày và tổng tiền; bảng kê cần tên bệnh nhân, ngày khám/đợt điều trị và tổng chi phí; đơn thuốc cần tên, ngày khám/kê đơn và chẩn đoán hoặc ICD-10; giấy ra viện cần tên, ngày nhập/xuất viện và chẩn đoán hoặc ICD-10.
- Nếu đã xác định chứng từ sai loại, không tạo thêm danh sách thiếu trường cho tệp đó. Nội dung yêu cầu bổ sung chỉ rõ mục, tên tệp và thông tin cần gửi lại; thông tin đầy đủ được lưu trong EvidenceJson, bản thông báo giới hạn 2.000 ký tự.
- Không bắt CCCD, tên bệnh nhân trên hóa đơn hoặc mã tra cứu trên mọi chứng từ. Thiếu ICD-10 nhưng có chẩn đoán vẫn để nhân viên xem xét; không suy đoán mã bệnh.
- Trường hiện diện nhưng mâu thuẫn tiếp tục theo các rule thẩm định. Điểm OCR thấp không ảnh hưởng phân luồng.
- Phê duyệt điều kiện yêu cầu đối chiếu theo V6 để tránh bỏ qua kiểm tra mới; kết quả cũ vẫn được giữ trong lịch sử.

Nếu có nhiều lỗi: ưu tiên yêu cầu bổ sung, sau đó diện từ chối, sau đó thẩm định. Lưu tất cả kết quả, không chỉ lỗi ưu tiên. Hồ sơ đạt mọi kiểm tra vẫn chờ nhân viên duyệt điều kiện; không tự chi trả. Nhân viên có thể từ chối hoặc phê duyệt điều kiện theo hướng dẫn tại staff/README.md. Thanh toán chưa được triển khai.

Yêu cầu bổ sung tự động được lưu vào NotificationOutbox và hiển thị trên màn khách hàng; không tạo quyết định giả danh nhân viên. Khách có thể gửi bổ sung vào cùng hồ sơ để tạo phiên bản mới. Yêu cầu bổ sung đang mở của nhân viên được giữ đến khi khách trả lời.

## API xác minh mô phỏng

POST /api/mock-tax/verify yêu cầu phiên đăng nhập STAFF/ASSESSOR/ADMIN và Origin cùng website. JSON đầu vào có bốn trường chuỗi SellerTaxCode, TemplateNumber, Series, InvoiceNumber.

| Số hóa đơn mẫu | Trạng thái | Xử lý |
|---|---|---|
| 00010001 | VALID | Đạt |
| 00010002 | CANCELLED | Thẩm định |
| 00010003 | REPLACED | Thẩm định |
| 00010004 | NOT_FOUND | Thẩm định |
| 00010005 | ERROR | Chưa xác minh được, thẩm định |
| Ngoài danh sách hoặc thiếu khóa | UNKNOWN | Chưa có dữ liệu mô phỏng, thẩm định |

Các số trên chỉ khớp với SellerTaxCode=MST-DEMO-001, TemplateNumber=DEMO-01, Series=DEMO/26E. Không suy luận trạng thái từ số hóa đơn hoặc mã tra cứu tùy ý. Có thể thêm ca thử rõ ràng trong ins.MockTaxInvoice. Không gọi cổng thuế thật và không gửi chứng từ ra ngoài.

POST /api/staff/claims/:number/evaluate với JSON {} chạy đối chiếu bộ chứng từ hiện tại. Khóa giao dịch kiểm tra lại trùng hóa đơn và trạng thái hồ sơ; kiểm tra phiên bản/lần OCR trước khi ghi.

## Kiểm thử

- node backend/rules-test.js
- node backend/rules-integration-test.js
- node backend/rules-api-test.js

Kiểm thử tích hợp tạo các hồ sơ riêng và dọn đúng các bản ghi thử nghiệm. Kiểm thử logic có cả điểm OCR rất thấp nhưng dữ liệu khớp, ranh giới thời gian chờ, sai lệch tên/tiền/ngày, thiếu chứng từ, xung đột OCR và mã bệnh chưa cấu hình.

## Bổ sung đơn thuốc J02

Migration 12_rules_j02.sql tạo phiên bản DEMO_RULES_V4_J02 kế thừa V3 và thêm mã J02 vào nhóm COMMON của demo. V5 kế thừa danh mục này; các evaluation cũ giữ nguyên. Không đổi mã J02 trên đơn thuốc thành J02.9.
