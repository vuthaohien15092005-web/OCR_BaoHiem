# Dữ liệu hợp đồng để đối chiếu hồ sơ

`02_seed.sql` chỉ tạo danh mục ICD-10, loại chứng từ và cấu hình quy tắc. `07_seed_contracts.sql` bổ sung dữ liệu hợp đồng gốc để backend so khớp với lời khai và dữ liệu trích xuất từ chứng từ. Các dữ liệu dưới đây đều là giả lập, không phải khách hàng hoặc hợp đồng thật.

## Chạy trong SSMS

Chọn đúng database đã chạy `01_schema.sql` và **`02_seed.sql` bản ICD-10 mới**, sau đó chạy:

1. **07_seed_contracts.sql**: ghi dữ liệu hợp đồng và hiển thị danh sách tham chiếu.
2. **08_test_contracts.sql**: kiểm tra dữ liệu đã nạp và các tình huống ngày hiệu lực/thời gian chờ.

Không cần `03`, `04` hoặc `05`. Nếu `01/02` đã chạy thành công thì không chạy lại chúng. Các thao tác phân luồng và đối chiếu của hệ thống sẽ nằm trong backend theo phương án đã thống nhất.

`07` chạy trong transaction, thêm thiếu và giữ nguyên dữ liệu đã có. Nếu một mã mẫu đã tồn tại nhưng nội dung hợp đồng/thành viên khác với bộ mẫu, script báo lỗi và rollback thay vì ghi đè. Có thể chạy lại để kiểm tra mà không sinh trùng hợp đồng, thành viên hoặc tờ khai.

## Dữ liệu được tạo

| Bảng | Số bản ghi mẫu | Mục đích |
|---|---:|---|
| `Person` | 4 | Chủ hợp đồng A, vợ, con và chủ hợp đồng B |
| `AppUser` | 2 | Hai chủ tài khoản khách hàng để thử quyền truy cập |
| `Policy` | 8 | Các trường hợp hiệu lực và thời gian chờ khác nhau |
| `PolicyStatusPeriod` | 10 | Trạng thái hợp đồng tại ngày khám, có lịch sử hết hạn/tạm ngưng |
| `PolicyMember` | 10 | Danh sách người được bảo hiểm gắn đúng từng hợp đồng |
| `HealthDeclaration` | 2 | Khai báo I10 và E11.9 cho người được bảo hiểm của hợp đồng 002 |

Script không tạo hồ sơ bồi thường, kết quả OCR, evaluation, quyết định hay thanh toán. Các bản ghi hợp đồng giữ lại sau khi chạy thành công; file `08` chỉ đọc và kiểm tra, không xóa chúng.

## Người tham chiếu

| Người mẫu | Số định danh giả lập | Ngày sinh | Quan hệ trong hợp đồng 001 |
|---|---|---|---|
| Nguyễn Văn An | `DEMO-ID-A001` | 15/03/1992 | Bên mua bảo hiểm/người được bảo hiểm chính |
| Trần Thu Hà | `DEMO-ID-A002` | 20/05/1994 | Vợ |
| Nguyễn Gia Bảo | `DEMO-ID-A003` | 10/08/2018 | Con |
| Lê Ngọc Linh | `DEMO-ID-B001` | 12/09/1990 | Chủ hợp đồng khác, không thuộc hợp đồng 001 |

Các số định danh có tiền tố `DEMO-ID` để nhận biết dữ liệu giả, không phải CCCD 12 chữ số. Nếu giao diện bắt buộc CCCD 12 chữ số, cần thống nhất bộ số giả dùng cho demo và cập nhật đồng bộ chứng từ/hợp đồng; không tự dùng số của người thật.

Tài khoản `demo.customer.a` là Nguyễn Văn An, sở hữu hợp đồng 001–007. `demo.customer.b` là Lê Ngọc Linh, sở hữu hợp đồng 008. Cả hai ban đầu có `IsEnabled=0`, `PasswordHash=NULL`: dùng làm danh tính/chủ dữ liệu để tra cứu, **chưa đăng nhập được**. Khi xây backend, tạo hash mật khẩu và kích hoạt tài khoản bằng chức năng khởi tạo tài khoản. Chạy lại seed không xóa hash hoặc đặt lại trạng thái đã cấu hình.

## Tình huống thử nghiệm

**Ngày sự kiện tham chiếu cố định: 15/10/2026.** Các kết quả dưới đây chỉ mô tả phần kiểm tra hợp đồng, không đảm bảo toàn bộ hồ sơ được duyệt. Đủ/thiếu chứng từ, chất lượng OCR, trùng hóa đơn và các quy tắc khác vẫn được đánh giá riêng.

| Hợp đồng | Thành viên chính | Thời hạn | Dùng để thử |
|---|---|---|---|
| `HD-DEMO-001` | `MB-DEMO-001-SELF` — Nguyễn Văn An | 01/01/2026–31/12/2026 | Hợp lệ tại ngày sự kiện, đủ chờ 30 ngày. Dùng J00/J02.9/J06.9 cho kịch bản thông thường |
| `HD-DEMO-002` | `MB-DEMO-002-SELF` — Nguyễn Văn An | 01/01/2025–31/12/2027 | Đủ chờ 365 ngày; có khai báo I10/E11.9 từ 01/01/2025 |
| `HD-DEMO-003` | `MB-DEMO-003-SELF` — Nguyễn Văn An | 01/10/2026–30/09/2027 | Ngày sự kiện thuộc thời hạn nhưng chưa đủ chờ 30 ngày |
| `HD-DEMO-004` | `MB-DEMO-004-SELF` — Nguyễn Văn An | 01/06/2026–31/05/2027 | Đủ chờ 30 ngày, chưa đủ 365 ngày khi thử I10/E11.9 |
| `HD-DEMO-005` | `MB-DEMO-005-SELF` — Nguyễn Văn An | 01/01/2025–30/09/2026 | Sự kiện sau ngày hết hạn; trạng thái EXPIRED từ 01/10/2026 |
| `HD-DEMO-006` | `MB-DEMO-006-SELF` — Nguyễn Văn An | 01/01/2026–31/12/2026 | Ngày sự kiện trong thời hạn nhưng hợp đồng SUSPENDED từ 01/10/2026 |
| `HD-DEMO-007` | `MB-DEMO-007-SELF` — Nguyễn Văn An | 01/01/2025–31/12/2027 | Đủ chờ 365 ngày nhưng không có tờ khai bệnh sử mẫu; khi hồ sơ ghi bệnh mạn tính thì kiểm tra/cảnh báo theo Rule 2.4 |
| `HD-DEMO-008` | `MB-DEMO-008-SELF` — Lê Ngọc Linh | 01/01/2026–31/12/2026 | Hợp đồng của khách hàng B; dùng kiểm thử quyền truy cập và trường hợp chọn sai người/hợp đồng |

Hợp đồng 001 còn có `MB-DEMO-001-SPOUSE` — Trần Thu Hà và `MB-DEMO-001-CHILD` — Nguyễn Gia Bảo. Dùng các mã này để thử dropdown thành viên theo hợp đồng, đối chiếu tên và trường hợp người được bảo hiểm khác bên mua bảo hiểm.

Không có bản khai y tế trong fixture là tình huống thiếu/chưa ghi nhận thông tin, không tự chứng minh khách hàng gian lận hoặc bệnh đã phát sinh trước ngày mua bảo hiểm. Backend/nhân viên phải xử lý theo quy tắc cảnh báo, không tự kết luận từ sự vắng mặt của dữ liệu.

Nếu đổi ngày khám trong demo, các kết quả thời gian chờ và hiệu lực có thể thay đổi. Không dùng ngày hiện tại để thay cho ngày khám trên hồ sơ. `08_test_contracts.sql` dùng đúng ngày cố định để kết quả thử có thể lặp lại.

## Ví dụ dữ liệu lời khai cần khớp

Kịch bản Ngoại trú thông thường có thể khai:

```text
Số hợp đồng: HD-DEMO-001
Mã người được bảo hiểm: MB-DEMO-001-SELF
Họ tên: Nguyễn Văn An
Số định danh giả lập: DEMO-ID-A001
Loại hình điều trị: OUTPATIENT
Ngày khám: 15/10/2026
Mã ICD trên chứng từ mẫu: J02.9
```

Đơn thuốc và các trường tên trên chứng từ phải dùng đúng người được bảo hiểm đã chọn. Mã hợp đồng, mã thành viên, tên và số định danh là bốn dữ liệu khác nhau; không dùng ID tự tăng của bảng thay cho mã in trên chứng từ.

Với kịch bản Nội trú, dùng `INPATIENT`, ngày nhập viện 15/10/2026 và ngày xuất viện không sớm hơn ngày nhập viện. Loại điều trị nằm trên bản khai hồ sơ, không bị cố định trong bộ hợp đồng này. Bộ tài liệu chưa có quy tắc hạn mức hoặc phạm vi quyền lợi khác nhau theo sản phẩm nên seed không tự thêm hạn mức hay tỷ lệ đồng chi trả.

## Truy vấn tra cứu phục vụ backend

```sql
-- Lấy UserId từ phiên đăng nhập đã xác thực, không tin UserId do trình duyệt tự gửi.
DECLARE @CustomerUserId bigint = (
    SELECT UserId FROM ins.AppUser WHERE Username = N'demo.customer.a'
);

SELECT p.PolicyId, p.PolicyNumber, p.EffectiveDate, p.ExpiryDate,
       m.PolicyMemberId, m.MemberNumber, pe.FullName, pe.IdentityNumber,
       m.CoverageStart, m.CoverageEnd
FROM ins.Policy p
JOIN ins.PolicyMember m ON m.PolicyId = p.PolicyId
JOIN ins.Person pe ON pe.PersonId = m.PersonId
WHERE p.OwnerUserId = @CustomerUserId
ORDER BY p.PolicyNumber, m.MemberNumber;
```

Backend còn phải kiểm tra trạng thái hợp đồng **tại ngày sự kiện** qua `PolicyStatusPeriod`, đối chiếu tên/mã từ lời khai và OCR, áp dụng thời gian chờ, kiểm tra bệnh sử và lưu các kết quả/bằng chứng. Seed chỉ cung cấp dữ liệu gốc để thực hiện các bước đó.

## Kiểm thử đã thực hiện

Đã chạy `01` → `02` → `06` → `07` hai lần → `08` trong một database SQL Server tạm riêng, không tạo procedure workflow. Kiểm tra đủ 8 hợp đồng, 10 thành viên, 4 cá nhân, 2 tài khoản, 2 tờ khai; xác nhận tám tình huống ngày/trạng thái, không có giai đoạn hiệu lực chồng lấn và phân tách quyền sở hữu A/B. Sau đó thử kích hoạt một tài khoản trong database tạm và chạy lại seed, xác nhận seed không đặt lại hash/trạng thái tài khoản. Database tạm đã được xóa sau kiểm thử.

Bộ seed chưa được chạy trên database nghiệp vụ của người dùng và chưa tự nối với giao diện demo đang lưu localStorage.
