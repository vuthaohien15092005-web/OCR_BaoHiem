# Giao diện nhân viên ClaimDesk

Đăng nhập tài khoản demo.staff tại /login/, sau đó truy cập / hoặc /staff/.
Mật khẩu khởi tạo nằm trong .local-accounts.txt; không đưa tệp này lên Git.

## Giao diện

- Bốn tab theo thiết kế PDF: Từ chối tự động, Cần bổ sung, Chờ thẩm định, Chờ chi trả.
- Thống kê, tìm theo mã/tên/hợp đồng, lọc Ngoại trú/Nội trú và ngày gửi theo múi giờ Việt Nam.
- Phân trang 8 hồ sơ, xuất CSV theo bộ lọc (có xử lý giá trị bắt đầu bằng ký tự công thức).
- Chi tiết chia hai vùng: chứng từ gốc và thông tin kiểm tra.
- Trình xem PNG/JPG/PDF/XML, chọn tệp, phóng to/thu nhỏ/xoay ảnh, tải tệp gốc.
- Tổng quan hợp đồng, trạng thái tại ngày sự kiện, sự kiện y tế, tài khoản thụ hưởng.
- Bảng đối chiếu riêng lời khai – OCR – hợp đồng; không dùng lời khai thay thế OCR.
- Nhật ký thực đọc từ ClaimEvent và lịch sử các lần gửi đọc từ ClaimSubmission.
- Tự cập nhật khi quay lại tab và mỗi 30 giây; giữ nguyên bộ lọc.
- Chế độ xem bố cục bằng dữ liệu minh họa không ghi CSDL hoặc gửi thông báo.

## Yêu cầu bổ sung đã hoạt động

1. Nhân viên mở hồ sơ đang tiếp nhận/kiểm tra/thẩm định, chờ xác nhận từ chối hoặc đang chờ khách bổ sung.
2. Chọn Yêu cầu bổ sung, tích loại chứng từ, chọn lý do và nhập hướng dẫn (tối đa 900 ký tự).
3. Xác nhận đã xem tài liệu và gửi.
4. Backend kiểm tra vai trò, trạng thái và phiên bản hồ sơ, rồi ghi trong một giao dịch SQL:
   - EvaluationRun: kiểm tra chứng từ thủ công, scope DOCUMENTS_ONLY, automatedRulesExecuted=false.
   - EvaluationDocument: các tệp đã được xem xét, không tạo dữ liệu OCR giả.
   - StaffDecision REQUEST_INFO, SupplementRequest, SupplementItem.
   - Claim chuyển PENDING_INFO, cập nhật ClaimEvent.
   - NotificationOutbox kênh PORTAL gửi tới đúng khách hàng.
5. Khách hàng thấy thông báo, sửa thông tin/tệp và gửi bổ sung trên cùng mã hồ sơ.
6. Backend tạo ClaimSubmission phiên bản mới, đóng SupplementRequest thành RESPONDED, chuyển hồ sơ về SUBMITTED.

Một requestId chống tạo trùng khi retry. Yêu cầu từ phiên bản cũ bị chặn.
Nếu gửi hướng dẫn mới khi hồ sơ đang chờ bổ sung, yêu cầu OPEN trước đó chuyển CANCELLED để giữ lịch sử; yêu cầu mới là yêu cầu OPEN duy nhất. Khách thấy hướng dẫn mới và thông báo tương ứng.
Khách hàng không được truy cập API chi tiết nhân viên hoặc gửi yêu cầu bổ sung cho chính mình.
Thông báo nội bộ/chi tiết quy tắc chỉ được lấy qua API có vai trò nhân viên.
Không có thay đổi schema bổ sung cho màn này.

## Từ chối và phê duyệt điều kiện

- Hồ sơ chờ thẩm định có nút Từ chối và Phê duyệt điều kiện. Hồ sơ thuộc diện tự động từ chối có nút Xác nhận từ chối.
- Mỗi quyết định bắt buộc nhập lý do, nội dung thông báo cho khách hàng và xác nhận đã kiểm tra hồ sơ.
- Phê duyệt chuyển hồ sơ sang PAYMENT_SETTLEMENT / WAITING_AMOUNT_ENTRY (Chờ chi trả). Thao tác này chưa ghi số tiền hoặc thực hiện thanh toán.
- Các lỗi điều kiện bảo hiểm, thời gian chờ, thiếu chứng từ hoặc hóa đơn đã chi trả chặn phê duyệt. Các cảnh báo thẩm định yêu cầu nhân viên kiểm tra, ghi lý do và tích xác nhận đã xử lý cảnh báo.
- Backend chỉ nhận quyết định từ STAFF/ASSESSOR/ADMIN, yêu cầu kết quả đối chiếu tự động hoàn tất và còn đúng phiên bản hồ sơ/OCR. Sửa dữ liệu sau đối chiếu phải chạy lại quy tắc.
- API POST /api/staff/claims/:number/decision nhận action (REJECT_MANUAL, CONFIRM_REJECTION hoặc APPROVE_CONDITIONS), requestId UUID, version, evaluationId, rowVersion, reason, customerMessage và acknowledgeWarnings.
- Giao dịch lưu StaffDecision, trạng thái Claim, ClaimEvent và thông báo PORTAL cùng lúc. Retry cùng requestId/nội dung không tạo quyết định hoặc thông báo trùng; thao tác đồng thời và dữ liệu cũ bị chặn.

OCR và Rules Engine đã hoạt động; xem ../ocr/README.md và ../backend/RULES.md.

## Phần chưa triển khai

Chuyển ngoại lệ, lưu số tiền và chi trả chưa được triển khai. Biểu mẫu nhập tiền chưa ghi SQL. Không có chuyển tiền thực.

## Kiểm thử

node backend/integration-test.js: 42 kiểm tra tích hợp đã qua trên SQL Server cục bộ.
Bao gồm luồng nhân viên yêu cầu bổ sung → khách nhận thông báo → gửi bổ sung → lưu phiên bản mới,
chống lặp, phiên bản cũ, chứng từ không phù hợp loại điều trị, phân quyền và lịch sử bất biến.
Script dọn đúng dữ liệu thử do chính nó tạo.

node backend/decisions-integration-test.js: kiểm thử phê duyệt, từ chối, phân quyền, cảnh báo, dữ liệu cũ, thao tác đồng thời, thông báo khách hàng và không phát sinh thanh toán. Script tạo và dọn các hồ sơ thử riêng.
