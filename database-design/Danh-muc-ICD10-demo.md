# Danh mục ICD-10 giới hạn cho bộ demo

Danh mục gồm sáu mã ICD-10 thật, dùng thay cho ba mã tổng quát `DEMO_COMMON`, `DEMO_SPECIAL`, `DEMO_EXCLUDED`. Tên tiếng Việt dưới đây là diễn giải để dùng trong giao diện, kèm tên tiếng Anh đối chiếu từ bảng ICD-10 của NHS. Không trộn mã ICD-10-CM vào danh mục này.

**Mã ICD-10 mô tả chẩn đoán hoặc lý do tiếp xúc dịch vụ y tế; nó không tự quy định quyền lợi bảo hiểm.** Nhóm COMMON/SPECIAL, thời gian chờ và cờ loại trừ dưới đây là cấu hình mô phỏng riêng của đồ án. Không dùng các nhóm này để kết luận bệnh có sẵn chỉ từ mã bệnh.

| Mã | Diễn giải tiếng Việt | Tên tiếng Anh trong danh mục tham chiếu | WaitingClass | IsExcluded | Thời gian chờ cấu hình |
|---|---|---|---|---:|---:|
| J00 | Viêm mũi họng cấp (cảm lạnh) | Acute nasopharyngitis [common cold] | COMMON | 0 | 30 ngày |
| J02.9 | Viêm họng cấp, không xác định | Acute pharyngitis, unspecified | COMMON | 0 | 30 ngày |
| J06.9 | Nhiễm trùng đường hô hấp trên cấp, không xác định | Acute upper respiratory infection, unspecified | COMMON | 0 | 30 ngày |
| I10 | Tăng huyết áp nguyên phát | Essential (primary) hypertension | SPECIAL | 0 | 365 ngày |
| E11.9 | Đái tháo đường típ 2 không có biến chứng | Type 2 diabetes mellitus, without complications | SPECIAL | 0 | 365 ngày |
| Z41.1 | Phẫu thuật tạo hình khác vì lý do ngoại hình thẩm mỹ | Other plastic surgery for unacceptable cosmetic appearance | COMMON | 1 | Kiểm tra loại trừ riêng; COMMON không làm mã này đủ điều kiện chi trả |

Z41.1 là mã lý do thực hiện dịch vụ, không phải tên một bệnh. Tên bảng `DiseaseCode` được giữ để không thay đổi cấu trúc đã thiết kế; có thể hiểu bảng này là danh mục mã chẩn đoán/lý do chăm sóc dùng trong demo.

## Cách lưu

- `DiseaseCode.IsDemo=0`: mã danh mục là mã ICD thật. Cột này không có nghĩa quy tắc bảo hiểm là thật.
- `DiseaseCode.IsChronic`: I10/E11.9 được gắn 1 để hỗ trợ kịch bản kiểm tra tiền sử trong demo; không đồng nghĩa người bệnh đã mắc trước ngày tham gia bảo hiểm.
- `RuleDisease.WaitingClass`: chỉ có `COMMON` hoặc `SPECIAL`, dùng để chọn 30/365 ngày từ `RuleSet`.
- `RuleDisease.IsExcluded`: cờ độc lập. Vì vậy không thêm giá trị `EXCLUDED` vào `WaitingClass`.
- `RuleDisease` của phiên bản mới `PDF_DEMO_ICD10_V2` chứa đúng sáu mã trên. Không phân loại một mã bất kỳ vào nhóm COMMON chỉ vì chưa tìm thấy cấu hình.

## Luồng xử lý khi OCR đọc mã

1. Lưu nguyên văn mã OCR vào `ExtractedField.RawValue`, ví dụ `J02.9`.
2. Chuẩn hóa định dạng được cho phép như chữ hoa và khoảng trắng; giữ giá trị gốc. Không tự sửa ký tự OCR nghi nhầm hoặc đoán mã chỉ từ triệu chứng.
3. Tra đúng mã trong `DiseaseCode`, sau đó tra `(RuleSetId, DiseaseCode)` trong `RuleDisease` của ruleset được chọn cho lần kiểm tra.
4. Với J02.9: kiểm tra chờ 30 ngày; Rule 2.2 không áp dụng. Với I10/E11.9: kiểm tra chờ 365 ngày; Rule 2.1 không áp dụng. Mã nằm trong danh mục không có nghĩa hồ sơ đã đạt tất cả các quy tắc khác.
5. Với Z41.1: Rule 2.3 ghi vi phạm loại trừ. Vẫn lưu toàn bộ lỗi và tuân theo ưu tiên trong PDF: thiếu/không đọc được chứng từ vào Tab 2 trước; còn lại vi phạm loại trừ vào Tab 1 chờ nhân viên xác nhận.
6. Mã ngoài danh mục, mã cha không đủ chi tiết như J02 thay vì J02.9, mã không đọc được hoặc không có cấu hình ruleset: không suy ra là hợp lệ. Ghi `UNKNOWN` cho kiểm tra liên quan và chuyển nhân viên xác nhận; nếu thiếu/không đọc được dữ liệu chứng từ thì xử lý theo ưu tiên bổ sung.
7. Một hồ sơ có nhiều mã: lưu mỗi mã như một occurrence, kiểm tra từng mã và tổng hợp kết quả/bằng chứng. Không chọn duy nhất mã có kết quả thuận lợi. Cách tổng hợp đa chẩn đoán cần được định nghĩa trước khi mở rộng ra ngoài bộ demo một chẩn đoán chính.

Backend OCR và bộ đánh giá quy tắc chưa được hiện thực trong bộ script thiết kế. Thay seed cập nhật danh mục tra cứu; không tự tạo tính năng suy ra ICD từ văn bản chẩn đoán.

## Database mới và database đã có seed cũ

**Database mới:** chạy theo thứ tự `01_schema.sql` → `02_seed.sql` → `03_workflow.sql`. Seed mới tạo `PDF_DEMO_ICD10_V2` với sáu mã thật và không tạo ba mã tổng quát.

**Đã chạy seed cũ:** chỉ chạy `05_upgrade_icd10_catalog.sql`. Script tạo ruleset mới, sao chép cấu hình quy tắc/chứng từ từ V1 và tạo sáu ánh xạ mới. Không xóa ba mã cũ, không sửa `HealthDeclaration`, snapshot hoặc các evaluation lịch sử. Nếu chạy lại và cấu hình đã đúng, script không thay đổi dữ liệu.

Khi tạo evaluation mới cho demo này, backend chọn chính xác `VersionCode='PDF_DEMO_ICD10_V2'`. Evaluation trước đây vẫn giữ `RuleSetId` cũ. Nếu muốn đánh giá lại hồ sơ cũ, tạo lần kiểm tra mới và ghi rõ lý do; không sửa đè lần kiểm tra đã có.

Hai file `02_seed.sql` và `05_upgrade_icd10_catalog.sql` phục vụ hai trường hợp khác nhau; không chạy lại seed ban đầu vào database đang có dữ liệu. Script nâng cấp không tự chuyển mã cũ thành một mã ICD cụ thể, vì một mã tổng quát cũ không đủ căn cứ để suy ra J00, I10 hay Z41.1.

## Nguồn đối chiếu mã

Danh mục tham chiếu: **NHS ICD-10 Fifth Edition, Volume 1**, đã đối chiếu trực tiếp khi cập nhật bộ seed.

- [NHS nhóm J00–J06](https://classbrowser.nhs.uk/ICD-10-5TH-Edition/vol1/block-j00-j06.htm): J00, J02.9, J06.9.
- [NHS nhóm I10–I15](https://classbrowser.nhs.uk/ICD-10-5TH-Edition/vol1/block-i10-i15.htm): I10.
- [NHS nhóm E10–E14](https://classbrowser.nhs.uk/ICD-10-5TH-Edition/vol1/block-e10-e14.htm): E11 và hậu tố .9 (không có biến chứng).
- [NHS nhóm Z40–Z54](https://classbrowser.nhs.uk/ICD-10-5TH-Edition/vol1/block-z40-z54.htm): Z41.1; danh mục phân biệt với chăm sóc tái tạo sau chấn thương/phẫu thuật ở Z42.

Các nguồn trên xác nhận mã và tên mã; **không phải nguồn cho cách phân nhóm bảo hiểm hoặc quyết định loại trừ của đồ án**.
