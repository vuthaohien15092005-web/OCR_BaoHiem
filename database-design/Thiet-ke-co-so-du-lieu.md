# Thiết kế cơ sở dữ liệu hệ thống bồi thường bảo hiểm sức khỏe

Thiết kế dùng SQL Server và gồm **34 bảng** trong schema `ins`. Dữ liệu dùng chung cho màn khách hàng và màn nhân viên qua backend. Phạm vi điều trị chỉ có **Ngoại trú (`OUTPATIENT`)** và **Nội trú (`INPATIENT`)**. OCR, đối chiếu và phân luồng là bước hỗ trợ thẩm tra; nhân viên xác nhận quyết định và xác định tiền ở các bước riêng.

## 1. Căn cứ và phạm vi

Thiết kế dựa trên ba PDF mới do người dùng cung cấp:

- **Thiết kế Màn hình Khách hàng.md.pdf**: thông tin khai báo, ba bước nộp hồ sơ, danh mục chứng từ theo Nội trú/Ngoại trú và trạng thái tổng quan khách hàng nhìn thấy.
- **Thiết kế Màn hình Nhân viên.md.pdf**: bốn tab, xác nhận từ chối, chuyển thẩm định ngoại lệ, yêu cầu bổ sung, duyệt điều kiện, xác định tiền và thanh toán mô phỏng.
- **Tài liệu Bộ Quy tắc & Phân luồng.md.pdf**: nhóm quy tắc 1, 2, 4; các mã lỗi; thứ tự ưu tiên phân luồng; chờ 30/365 ngày; đối chiếu hóa đơn, bảng kê, đơn thuốc hoặc giấy ra viện.

Các tài liệu DOCX trước đó và giao diện demo cũ không được dùng để ghi đè yêu cầu của ba PDF này. Không thêm loại hình nha khoa, thai sản hoặc tai nạn; không thêm hạn mức, đồng chi trả hoặc công thức tính tiền vì bộ PDF mới chưa quy định các nội dung đó.

## 2. Những quyết định thiết kế chính

1. **Hồ sơ gốc khác bản khai.** `Claim` là hồ sơ tồn tại xuyên suốt. Mỗi lần khách hàng gửi hoặc bổ sung tạo `ClaimSubmission` mới và danh sách tệp tương ứng. Không ghi đè lời khai cũ.
2. **Tệp gốc khác dữ liệu OCR.** File lưu tại kho tệp, database giữ đường dẫn nội bộ, loại file, kích thước và SHA-256. Mỗi lần OCR/đọc XML/đọc PDF có một `ExtractionRun` riêng. Không chạy OCR lên XML; dùng XML parser.
3. **Sửa OCR không xóa kết quả gốc.** `FieldCorrection` lưu chuỗi sửa trước/sau, lý do và người sửa. Một lần kiểm tra phải chốt chính xác những giá trị và correction đã dùng.
4. **Kết quả tự động khác quyết định nhân viên.** `EvaluationRun.AutoRoute` lưu đề xuất của hệ thống; `Claim.WorkflowStatus` lưu nơi đang xử lý; `StaffDecision` lưu quyết định của con người. Khi chuyển ngoại lệ từ Tab 1 sang Tab 3, đề xuất gốc vẫn giữ nguyên.
5. **Duyệt điều kiện khác duyệt tiền và thanh toán.** `StaffDecision` không chứa `ApprovedAmount`. Số tiền chỉ có trong `Settlement` ở Tab 4; kết quả mỗi lần thử thanh toán nằm trong `PaymentAttempt`.
6. **Một hồ sơ có nhiều lỗi.** Mỗi quy tắc có một dòng `EvaluationResult`; một `PrimaryIssueCode` chỉ dùng để trình bày lý do chính. Các lỗi khác vẫn còn để tra cứu.
7. **Lịch sử có thể giải thích lại.** Mỗi lần kiểm tra lưu ruleset, bản khai, phiên bản dữ liệu, thông tin hợp đồng tại ngày sự kiện và dữ liệu hiệu dụng trong snapshot JSON.

## 3. Các nhóm bảng

| Nhóm | Bảng | Công dụng |
|---|---|---|
| Tài khoản và hợp đồng | `Person`, `AppUser`, `Policy`, `PolicyStatusPeriod`, `PolicyMember` | Cá nhân, vai trò, hợp đồng, hiệu lực theo thời gian và người được bảo hiểm |
| Cấu hình nghiệp vụ | `DiseaseCode`, `HealthDeclaration`, `RuleSet`, `RuleDisease`, `RuleDefinition` | Bệnh sử đã khai báo, phân nhóm bệnh, loại trừ, thời gian chờ, phiên bản quy tắc |
| Danh mục chứng từ | `DocumentType`, `DocumentRequirement` | Bốn loại giấy tờ, ba loại bắt buộc theo từng hình thức điều trị |
| Hồ sơ và các lần gửi | `Claim`, `ClaimSubmission`, `DocumentFile`, `SubmissionDocument` | Chủ sở hữu, bản khai, tệp gốc và danh sách tệp của từng lần gửi |
| Nhận dạng và chỉnh sửa | `ExtractionRun`, `ExtractedField`, `ExtractedLineItem`, `FieldCorrection` | OCR/parser, trường dữ liệu, dòng chi tiết, lịch sử chỉnh sửa |
| Kiểm tra và đối chiếu | `EvaluationRun`, `EvaluationDocument`, `EvaluationResult`, `ComparisonResult` | Snapshot đầu vào, kết quả mọi quy tắc, đối chiếu ba chiều và giữa chứng từ |
| Hóa đơn và đối soát | `InvoiceSnapshot`, `TaxVerification`, `DuplicateMatch` | Bộ khóa hóa đơn, kết quả Mock API thuế, các cặp hóa đơn trùng |
| Quyết định và bổ sung | `StaffDecision`, `SupplementRequest`, `SupplementItem` | Xác nhận nhân viên, từng yêu cầu bổ sung và checklist giấy tờ |
| Xác định tiền và chi trả | `Settlement`, `PaymentAttempt` | Các phiên bản số tiền, thông tin nhận tiền và lần gọi Mock Bank |
| Lịch sử và thông báo | `ClaimEvent`, `NotificationOutbox` | Nhật ký nghiệp vụ, thông báo portal/SMS/email và trạng thái gửi lại |

Chi tiết cột, kiểu dữ liệu, PK, FK, CHECK và UNIQUE nằm trong **Tu-dien-du-lieu.md**. Đây là mô hình đầy đủ cho phạm vi các PDF; 34 bảng bao gồm cả bảng liên kết, cấu hình, snapshot và lịch sử, không phải 34 màn hình.

## 4. Quan hệ chính

```mermaid
erDiagram
    Person ||--o{ AppUser : has
    AppUser ||--o{ Policy : owns
    Policy ||--o{ PolicyMember : covers
    Policy ||--o{ PolicyStatusPeriod : changes
    PolicyMember ||--o{ HealthDeclaration : declares
    AppUser ||--o{ Claim : submits
    Claim ||--o{ ClaimSubmission : versions
    Claim ||--o{ DocumentFile : stores
    ClaimSubmission ||--o{ SubmissionDocument : includes
    DocumentFile ||--o{ SubmissionDocument : reused
    DocumentFile ||--o{ ExtractionRun : extracts
    ExtractionRun ||--o{ ExtractedField : reads
    ExtractedField ||--o{ FieldCorrection : corrects
    ClaimSubmission ||--o{ EvaluationRun : evaluates
    RuleSet ||--o{ EvaluationRun : governs
    EvaluationRun ||--o{ EvaluationResult : checks
    EvaluationRun ||--o{ ComparisonResult : compares
    EvaluationRun ||--o{ InvoiceSnapshot : freezes
    InvoiceSnapshot ||--o{ TaxVerification : verifies
    EvaluationRun ||--o{ StaffDecision : reviews
    StaffDecision ||--o{ SupplementRequest : requests
    SupplementRequest ||--o{ SupplementItem : lists
    StaffDecision ||--o{ Settlement : approves
    Settlement ||--o{ PaymentAttempt : pays
    Claim ||--o{ ClaimEvent : records
    Claim ||--o{ NotificationOutbox : notifies
```

Đây là sơ đồ rút gọn để đọc luồng chính. **ERD-day-du.mmd** chứa đầy đủ quan hệ và bảng. Một hợp đồng có nhiều thành viên; một khách hàng có nhiều hồ sơ; một hồ sơ có nhiều lần gửi, nhiều lần OCR, nhiều lần kiểm tra và nhiều sự kiện.

## 5. Trạng thái và thứ tự phân luồng

| Trạng thái nội bộ | Tab nhân viên | Trạng thái khách hàng | Điều kiện |
|---|---:|---|---|
| `DRAFT` | — | Không liệt kê là đã gửi | Hồ sơ nháp, chưa có bản khai hợp lệ |
| `SUBMITTED`, `PROCESSING` | Chưa phân tab nghiệp vụ | Đang xử lý | Server nhận và xử lý nền |
| `PENDING_INFO` chưa gửi yêu cầu | 2 | Đang xử lý | Hệ thống phát hiện thiếu/lỗi, nhân viên chưa xác nhận |
| `PENDING_INFO` có yêu cầu `OPEN` | 2 | Cần bổ sung | Nhân viên đã gửi checklist |
| `AUTO_REJECTED` | 1 | Đang xử lý | Chưa phải kết quả từ chối chính thức |
| `MANUAL_REVIEW` | 3 | Đang xử lý | Hồ sơ sạch, có cảnh báo hoặc chuyển ngoại lệ |
| `PAYMENT_SETTLEMENT` | 4 | Đã duyệt | Đã được duyệt điều kiện, chưa thanh toán thành công |
| `REJECTED` | Lịch sử | Từ chối | Nhân viên đã xác nhận từ chối |
| `PAID` | Lịch sử | Đã duyệt, kèm “đã chi trả mô phỏng” | Mock Bank trả thành công |

`SettlementStage` mô tả chi tiết Tab 4: `WAITING_AMOUNT_ENTRY` → `WAITING_PAYMENT_EXECUTION` → `PAYMENT_PROCESSING` → `PAID_SUCCESS`. Có thêm `PAYMENT_FAILED` để lưu thất bại. `PaymentAttempt.UNKNOWN` dành cho trường hợp chưa xác định được kết quả; không được coi là thất bại để tự động chuyển lại tiền.

**Thứ tự từ tài liệu PDF mới được giữ nguyên:**

1. Thiếu chứng từ hoặc ảnh/OCR không đủ dùng → **Tab 2**.
2. Nếu không vướng ưu tiên 1, có vi phạm điều kiện hoặc trùng hóa đơn → **Tab 1**.
3. Còn cảnh báo hoặc tất cả kiểm tra đã đạt → **Tab 3**.
4. Chỉ nhân viên duyệt điều kiện ở Tab 3 mới chuyển sang **Tab 4**.

Ví dụ: hồ sơ vừa thiếu đơn thuốc, vừa chưa đủ thời gian chờ vẫn vào Tab 2; cả hai lỗi được lưu. Sau bổ sung và kiểm tra lại, hồ sơ có thể chuyển Tab 1. Không sử dụng đề xuất cũ trong hội thoại là “đủ căn cứ từ chối thì luôn ưu tiên Tab 1” để thay thế thứ tự đã quy định trong PDF.

**Kiểm tra chưa hoàn tất không phải là đạt.** `EvaluationResult.Outcome` có `PASS`, `FAIL`, `UNKNOWN`, `NOT_APPLICABLE`, `ERROR`. Thiếu kết quả của một quy tắc khiến procedure từ chối chốt phân luồng. Với lỗi không xác định ngoài lỗi thiếu/không đọc được chứng từ, đưa sang thẩm định và gắn `REVIEW_INCOMPLETE_CHECKS`; đây là trạng thái kỹ thuật bổ sung để không gán hồ sơ sạch khi API hoặc engine bị lỗi.

## 6. Ánh xạ quy tắc vào dữ liệu

| Quy tắc | Dữ liệu kiểm tra | Cách lưu kết quả |
|---|---|---|
| 1.1 | `PolicyStatusPeriod`, ngày khám/ngày nhập viện | Trạng thái tại ngày sự kiện; không dùng trạng thái hiện tại thay cho quá khứ |
| 1.2 | Mã thành viên khai báo, `PolicyMember`, `Person` | FK hỗ trợ tra cứu; quy tắc vẫn kiểm tra đúng người và đúng hợp đồng |
| 1.3 | `Policy.EffectiveDate/ExpiryDate`, ngày sự kiện | Lưu bằng chứng và các ngày đã so sánh |
| 2.1, 2.2 | `RuleSet` 30/365 ngày, `RuleDisease`, ngày hiệu lực | Chọn nhóm bệnh phù hợp; nhóm còn lại `NOT_APPLICABLE`, không cộng dồn hai thời gian chờ |
| 2.3 | `DiseaseCode`, `RuleDisease.IsExcluded` | Danh mục phiên bản giả lập, không tự suy luận mã còn thiếu |
| 2.4 | `HealthDeclaration`, chẩn đoán hiệu dụng trong snapshot | Cảnh báo cần thẩm định, không tự kết luận gian lận hoặc bệnh có sẵn |
| 4.0 | `DocumentRequirement` và `SubmissionDocument` | Đủ loại chứng từ bắt buộc tại đúng lần gửi; server kiểm tra lại dù giao diện đã kiểm tra |
| 4.1 | `InvoiceSnapshot`, `DuplicateMatch` | Khớp đủ mẫu số + ký hiệu + số hóa đơn + MST của hồ sơ khác đã được tiếp nhận |
| 4.2 | `TaxVerification` | `VALID`, `CANCELLED`, `REPLACED`, `NOT_FOUND`; lỗi kỹ thuật là `ERROR/UNKNOWN`, không phải `NOT_FOUND` |
| 4.3 ảnh | `ExtractionRun`, `ExtractedField.ValueStatus` | `PENDING_REUPLOAD_INVOICE` và checklist đúng loại chứng từ bị lỗi |
| 4.3 dữ liệu | `ComparisonResult`, snapshot hóa đơn/bảng kê/giấy khám | Tách kiểm tra tên, tiền và ngày để lưu rõ các sai lệch |

Danh mục `RuleDefinition` có 14 phép kiểm tra vì Rule 4.3 được tách thành chất lượng ảnh, tên, tiền và ngày. Mã `SourceRule` giữ số quy tắc gốc trong tài liệu.

### Kiểm tra hóa đơn trùng

- Chuẩn hóa khoảng trắng và quy ước chuỗi; **không ép số hóa đơn, ký hiệu hoặc MST thành số**, tránh mất số 0 đầu.
- Cả bốn thành phần phải đọc được và đủ tin cậy mới đánh dấu khớp 100%. Thiếu một thành phần là `UNKNOWN`, không tự tạo giá trị.
- Loại trừ chính `ClaimId` đang xét để bản bổ sung không trùng với chính hồ sơ của mình.
- Các bản PDF/XML/ảnh của cùng hóa đơn trong cùng hồ sơ phải được nhóm là một hóa đơn logic khi tổng hợp, tránh cộng tiền nhiều lần. `DocumentFile` vẫn giữ từng tệp và `InvoiceSnapshot` vẫn giữ từng nguồn.
- Khi tra cứu, lấy bản snapshot hiệu dụng gần nhất của mỗi hồ sơ đã tiếp nhận, không dùng tất cả kết quả OCR lịch sử như các hóa đơn độc lập. `DuplicateMatch` lưu cặp phát hiện và trạng thái tại thời điểm kiểm tra.
- Database **không có UNIQUE trên bốn khóa hóa đơn**, vì cần tiếp nhận và lưu được trường hợp trùng để thẩm định.
- Theo câu chữ “đã tiếp nhận/thanh toán” trong PDF, bản thiết kế cho phép tra cứu cả hồ sơ đã tiếp nhận nhưng chưa thanh toán; không thu hẹp thành chỉ các ca đã trả tiền. Việc có loại trừ hồ sơ từng bị từ chối khỏi tập tra cứu hay không chưa được tài liệu quy định; backend phải cấu hình rõ khi triển khai, không tự sửa lịch sử. Mặc định thiết kế đề xuất tra cứu mọi hồ sơ đã có `SubmittedAt`, trừ chính hồ sơ đang xét.

### Đối chiếu tiền và ngày

Tổng tiền hóa đơn bằng tổng tiền bảng kê với dung sai **0 VND**. Nếu có nhiều hóa đơn/bảng kê, việc nhóm cùng đợt điều trị phải được xác định trong snapshot trước khi cộng. Không ép bằng nhau giữa số tiền khách đề nghị và toàn bộ chi phí hóa đơn nếu bộ quy tắc chưa yêu cầu.

Ngày y tế dùng ngày khám cho Ngoại trú, ngày nhập viện cho Nội trú theo công thức trong tài liệu. Giữ thêm ngày ra viện để so sánh và tra cứu. Nếu chứng từ cần cách xác định ngày khác, chuyển nhân viên kiểm tra; không tự thay đổi công thức.

## 7. Luồng ghi dữ liệu

### Khách hàng gửi lần đầu

Backend xác thực khách hàng và quyền đối với hợp đồng; tạo `Claim`, bản khai `ClaimSubmission` và các `DocumentFile`; liên kết tệp qua `SubmissionDocument`. Khi tiếp nhận hợp lệ, cập nhật `SubmittedAt`, ghi sự kiện và trả mã hồ sơ ngay. Công việc OCR/kiểm tra chạy nền sau đó.

Lưu tệp vào kho riêng trước khi hoàn tất transaction dữ liệu, rồi có cơ chế dọn tệp mồ côi nếu transaction thất bại. `StorageKey` không phải URL công khai; tải chứng từ luôn qua kiểm tra quyền backend.

### Xử lý nền và chạy lại quy tắc

Ghi `ExtractionRun`, các trường và dòng chi tiết. Tạo `EvaluationRun` với `DataVersion` hiện tại; chốt `InputSnapshotJson`, danh sách tệp/lần trích xuất, thông tin hợp đồng và các bản sửa OCR đã dùng. Ghi đầy đủ kết quả, so sánh, snapshot hóa đơn và lần kiểm tra thuế, rồi gọi `ins.usp_ApplyRouting`.

Engine OCR và logic đánh giá từng quy tắc nằm trong backend; các SQL procedure đi kèm chỉ quản lý **workflow sau khi có kết quả**, không giả định đã xây xong OCR hoặc rules engine.

### Nhân viên sửa dữ liệu OCR

Trong transaction có khóa hồ sơ: xác nhận quyền và nguồn OCR thuộc hồ sơ; đọc giá trị hiệu dụng hiện tại; ghi `FieldCorrection` nối tiếp; tăng `Claim.CurrentDataVersion`; ghi `ClaimEvent`; tạo lần kiểm tra mới. Không sửa `ExtractedField.RawValue` và không xóa lần kiểm tra trước. Không cho chỉnh hồ sơ đã duyệt điều kiện/đã trả tiền theo luồng hiện tại; muốn mở lại cần thiết kế nghiệp vụ mở lại riêng.

`InputSnapshotJson` cần có cấu trúc được backend kiểm định, gồm `schemaVersion`, `submissionId`, `dataVersion`, thông tin hợp đồng/thành viên tại ngày sự kiện, các trường hiệu dụng, danh sách `fieldCorrectionId` và quy tắc chuẩn hóa đã áp dụng. JSON hợp lệ về cú pháp chưa có nghĩa nội dung đã đủ để xét duyệt.

### Khách hàng bổ sung

Backend kiểm tra hồ sơ thuộc khách hàng và có `SupplementRequest.OPEN`. Trong một transaction: tạo bản khai mới (sao chép các trường không đổi), tăng `CurrentDataVersion`, lưu tệp mới, liên kết lại các tệp còn hiệu lực, đánh dấu yêu cầu đã trả lời và liên kết `ResponseSubmissionId`, chuyển trạng thái `PROCESSING`, ghi sự kiện và lên lịch OCR/kiểm tra lại. Không gọi bản gửi cũ là đã đủ chỉ vì tổng số tệp của toàn bộ lịch sử bằng ba.

### Quyết định và thanh toán

`usp_StaffAction` kiểm tra tab, vai trò và phiên bản dữ liệu. Xác nhận từ chối hoặc gửi bổ sung mới tạo thông báo tương ứng; chuyển ngoại lệ chỉ đổi trạng thái nội bộ. Duyệt điều kiện không nhận tham số số tiền.

`usp_SaveSettlement` chỉ chạy ở Tab 4. Mỗi lần sửa số tiền tạo một phiên bản mới, chỉ một bản `IsCurrent=1`. Tên tài khoản, ngân hàng và số tài khoản được chụp lại từ bản khai đang dùng.

`usp_ExecuteMockPayment` khóa hồ sơ, kiểm tra chưa có khoản thành công/chưa rõ kết quả, dùng `IdempotencyKey` chống bấm lặp. Chỉ kết quả Mock Bank thành công mới chuyển `PAID` và tạo thông báo hoàn tất; thất bại vẫn ở Tab 4. Procedure mô phỏng ngay trong SQL, **không chuyển tiền và không gọi ngân hàng thật**. Nếu chuyển thành một Mock API HTTP độc lập, không giữ transaction SQL trong lúc chờ mạng: worker cần ghi attempt trước, gọi API ngoài transaction và cập nhật kết quả bằng một transaction mới.

## 8. Ràng buộc và phân quyền

- Dùng FK để tránh liên kết chứng từ, bản gửi, evaluation, quyết định hoặc settlement của hồ sơ khác vào cùng hồ sơ.
- `CHECK` giới hạn đúng Nội trú/Ngoại trú, điều kiện các ngày, tiền dương, trạng thái và dữ liệu JSON.
- `rowversion` hỗ trợ backend phát hiện màn hình đã cũ; `CurrentDataVersion` ngăn quyết định dựa trên kết quả trước khi sửa dữ liệu.
- Chỉ một yêu cầu bổ sung đang mở, một settlement hiện tại và tối đa một payment thành công trên mỗi hồ sơ, nhờ filtered unique index.
- Khách hàng chỉ đọc hồ sơ của mình qua API. `vw_CustomerClaim` tách thông tin tổng quan nhưng **bản thân view không tự lọc người đăng nhập**; backend bắt buộc thêm `WHERE CustomerUserId=@AuthenticatedUserId`.
- Backend không tin `UserId`/`RoleCode` gửi từ trình duyệt. Tài khoản kết nối database của ứng dụng không nên là `sa` hoặc `db_owner`; chỉ cấp quyền cần thiết cho backend. Phân vai demo dùng một `RoleCode` trên mỗi tài khoản; `STAFF` được xử lý cả thẩm định và thanh toán theo tài liệu.
- Mật khẩu chỉ lưu hash do backend tạo. Số CCCD, số điện thoại, số tài khoản và mã hóa đơn dùng chuỗi. Không lưu mật khẩu thật/token API trong bộ SQL.
- Các bảng bản khai, OCR gốc, snapshot, quyết định và lịch sử được xem là append-only ở nghiệp vụ. Script không tự cấp quyền hay triển khai cơ chế chống sửa tuyệt đối; cần phân quyền và chính sách backup trước khi dùng dữ liệu thực.
- Kiểm tra không chồng lấn `PolicyStatusPeriod`, phiên bản hợp đồng và lịch sử thành viên phải được backend xác nhận khi ghi. FK/CHECK cơ bản không thể thay thế mọi ràng buộc liên bảng hoặc thời gian.

## 9. Các điểm chưa được tài liệu quy định

Thiết kế giữ khả năng cấu hình, không biến các giả định dưới đây thành quy tắc từ chối mới:

- **Ngưỡng OCR:** `OcrReviewThreshold=NULL` trong seed vì tài liệu chưa đưa tỷ lệ cụ thể. Trường thiếu/sai định dạng vẫn được đánh dấu. Khi chọn ngưỡng phải xác nhận với nhóm và đánh giá trên bộ chứng từ mẫu.
- **Tên khớp:** backend chuẩn hóa Unicode, khoảng trắng và cách viết thống nhất; mức cho phép khác dấu hoặc độ tương đồng tên chưa được quy định. Lưu cả giá trị gốc/chuẩn hóa và phiên bản thuật toán; không tự đặt điểm fuzzy match để duyệt.
- **Mức tiền:** chưa có hạn mức, tỷ lệ đồng chi trả hay cấm tiền duyệt vượt tiền đề nghị trong PDF. SQL chỉ kiểm tra tiền dương; người nhập phải ghi cách tính. Không tự thêm điều kiện từ chối hoặc tự tính theo phần trăm.
- **Danh mục ICD-10 và bệnh có sẵn:** seed đã cập nhật sáu mã thật: J00, J02.9, J06.9, I10, E11.9, Z41.1 trong ruleset `PDF_DEMO_ICD10_V2`. Phân nhóm thông thường/đặc biệt/loại trừ vẫn là cấu hình bảo hiểm mô phỏng, không phải quy định bảo hiểm thực tế. Xem **Danh-muc-ICD10-demo.md** để biết tên mã, ánh xạ và nguồn NHS. Mã ngoài danh mục hoặc chưa xác định được không mặc định là bệnh thông thường. Cờ bệnh mạn tính không tự chứng minh bệnh đã có trước khi mua bảo hiểm.
- **Một hay nhiều hóa đơn trong một hồ sơ:** mô hình hỗ trợ nhiều tệp và nhiều hóa đơn; bản demo có thể giới hạn một hóa đơn logic để bám mẫu. Quy tắc nhóm các bản PDF/XML/ảnh của cùng hóa đơn cần được backend thực hiện.
- **Xử lý lại sau từ chối hoặc đã thanh toán:** không nằm trong PDF; không triển khai tự động mở lại, hoàn tiền hoặc thanh toán nhiều đợt. Mô hình hiện tại cho một lần chi trả thành công trên mỗi hồ sơ.
- **Tài liệu khách hàng không có màn bổ sung chi tiết:** database đã hỗ trợ bổ sung vì Tab 2 yêu cầu khách gửi lại. Khi làm giao diện cần bổ sung chức năng này vào màn theo dõi hồ sơ.

## 10. Bộ script và cách sử dụng

1. Nếu chưa có database, có thể chạy **00_create_database_optional.sql** trong `master`, hoặc tạo `OCR_BaoHiem` bằng SSMS. Script không xóa database đã tồn tại.
2. Chọn database rỗng muốn sử dụng trong SSMS, chạy **01_schema.sql**. Script dừng nếu schema `ins` đã có bảng, không ghi đè dữ liệu cũ.
3. Chạy **02_seed.sql** để tạo cấu hình bảo hiểm mô phỏng, sáu mã ICD-10 thật và bốn loại chứng từ. Không tạo tài khoản đăng nhập thật hoặc dữ liệu khách hàng thật.
4. Chạy **03_workflow.sql** để tạo hai view và bốn stored procedure.
5. Tùy chọn chạy **04_smoke_test_rollback.sql** trong môi trường kiểm thử. Dữ liệu thử được tạo trong transaction và rollback.
6. Tùy chọn chạy **06_test_icd10_catalog.sql** để kiểm tra sáu mã, nhóm và thời gian chờ.

Nếu database đã có seed cũ `PDF_DEMO_V1`, **không chạy lại 02_seed.sql**. Chạy **05_upgrade_icd10_catalog.sql** để tạo ruleset mới `PDF_DEMO_ICD10_V2`, giữ nguyên mã tổng quát và cấu hình cũ phục vụ lịch sử. Backend chọn rõ ruleset V2 cho lần đánh giá mới; script không tự đánh giá lại hồ sơ cũ hoặc suy diễn mã ICD cụ thể từ mã tổng quát trước đây.

Các script phải chạy theo thứ tự. `01_schema.sql` và `02_seed.sql` dành cho lần thiết lập đầu tiên, không phải migration có thể chạy lặp tùy ý. `03_workflow.sql` dùng `CREATE OR ALTER` để cập nhật view/procedure.

**Kiểm thử:** script đã được thực thi trên SQL Server Express cục bộ trong một database tạm độc lập; tạo đủ 34 bảng, seed và workflow thành công. Smoke test có 19 kiểm tra điều kiện, bao gồm ưu tiên nhiều lỗi, giữ trạng thái khách hàng trước xác nhận, chuyển ngoại lệ, checklist bổ sung, duyệt điều kiện không nhập tiền, lịch sử sửa tiền, thanh toán thất bại, thử lại và chống chi trả/thông báo trùng. Database tạm được xóa sau kiểm thử. Chưa tạo database nghiệp vụ hoặc kết nối giao diện hiện tại với bộ schema này.

**Cập nhật ICD-10:** đã kiểm thử cả cài mới bằng seed V2 và nâng cấp từ seed V1 sang V2, chạy migration lặp lại hai lần và xác nhận ba ánh xạ cũ vẫn còn nguyên. Mười kiểm tra danh mục bổ sung bao gồm sáu mã thật, ba nhóm cấu hình, không tự khớp mã cha, thời gian chờ 30/365 ngày và sáu trường hợp kiểm tra ranh giới ngày/cờ loại trừ. Kiểm thử danh mục xác nhận cấu hình và công thức ngày, không thay thế kiểm thử engine OCR hoặc suy luận y khoa.

## 11. Phần cần triển khai ở backend

Tệp SQL là thiết kế nền và các thao tác workflow chính. Backend còn phải thực hiện đăng nhập/phân quyền, lưu nháp và nộp hồ sơ, upload an toàn, OCR/parser, quản lý correction, đánh giá từng rule, chốt snapshot, phát hiện hóa đơn trùng, xử lý bổ sung và worker thông báo. Việc cập nhật trạng thái, sự kiện và outbox cần chung transaction. Không cho frontend ghi trực tiếp vào database.

Với SQL Server Express trên máy hiện tại, backend có thể dùng Windows Authentication qua `Server=.\SQLEXPRESS;Database=OCR_BaoHiem;Integrated Security=True`. Cấu hình chứng chỉ kết nối phải phù hợp môi trường triển khai; không đưa mật khẩu vào mã nguồn. Việc lựa chọn backend và kết nối thực tế sẽ thực hiện ở bước triển khai, sau khi người dùng duyệt thiết kế này.
