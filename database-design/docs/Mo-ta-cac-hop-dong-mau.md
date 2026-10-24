# Mô tả các hợp đồng bảo hiểm mẫu

Dữ liệu tham chiếu cho hệ thống OCR và đối chiếu hồ sơ bồi thường

Bộ dữ liệu gồm 8 hợp đồng giả lập, dùng để kiểm thử việc đối chiếu lời khai, chứng từ và thông tin hợp đồng. Mỗi hợp đồng đại diện cho một tình huống về người được bảo hiểm, hiệu lực, thời gian chờ hoặc bệnh sử khai báo.

Ngày sự kiện tham chiếu: 15/10/2026. Phạm vi điều trị: Nội trú và Ngoại trú. Các kết quả trong tài liệu chỉ mô tả phần kiểm tra hợp đồng; hồ sơ vẫn phải được kiểm tra chứng từ, OCR, hóa đơn và các quy tắc còn lại.

### Danh sách hợp đồng

| Số hợp đồng | Mục đích kiểm thử |
| --- | --- |
| HD-DEMO-001 | Hợp lệ cho kịch bản bệnh thông thường; có ba thành viên gia đình. |
| HD-DEMO-002 | Đủ thời gian chờ bệnh đặc biệt; đã khai báo I10 và E11.9. |
| HD-DEMO-003 | Chưa đủ thời gian chờ 30 ngày. |
| HD-DEMO-004 | Đủ chờ thông thường nhưng chưa đủ chờ 365 ngày. |
| HD-DEMO-005 | Đã hết hạn trước ngày sự kiện. |
| HD-DEMO-006 | Đang tạm ngưng tại ngày sự kiện. |
| HD-DEMO-007 | Đủ chờ 365 ngày; không có tờ khai bệnh sử mẫu. |
| HD-DEMO-008 | Thuộc khách hàng khác; dùng kiểm thử quyền truy cập. |

### Quy ước sử dụng

Một cá nhân có thể tham gia nhiều hợp đồng. Bộ seed có 4 cá nhân và 10 quan hệ thành viên được bảo hiểm, không phải 10 người khác nhau. Có 2 tài khoản khách hàng: demo.customer.a và demo.customer.b.

Danh mục sử dụng mã ICD-10 thật nhưng việc chia nhóm thông thường/đặc biệt/loại trừ và thời gian chờ là cấu hình mô phỏng của đồ án. Tài liệu không tạo điều khoản, hạn mức hay cam kết bảo hiểm thực tế.

Dữ liệu gốc: 07_seed_contracts.sql; cấu hình bệnh và thời gian chờ: 02_seed.sql, phiên bản PDF_DEMO_ICD10_V2; kiểm tra dữ liệu mẫu: 08_test_contracts.sql.

## Khách hàng và người được bảo hiểm

Thông tin dùng làm dữ liệu chuẩn khi đối chiếu tên và mã thành viên

| Họ tên | Ngày sinh | Số định danh giả lập |
| --- | --- | --- |
| Nguyễn Văn An | 15/03/1992 | DEMO-ID-A001 |
| Trần Thu Hà | 20/05/1994 | DEMO-ID-A002 |
| Nguyễn Gia Bảo | 10/08/2018 | DEMO-ID-A003 |
| Lê Ngọc Linh | 12/09/1990 | DEMO-ID-B001 |

### Chủ sở hữu hợp đồng

| Tài khoản | Chủ tài khoản | Hợp đồng sở hữu |
| --- | --- | --- |
| demo.customer.a | Nguyễn Văn An | HD-DEMO-001 đến HD-DEMO-007 |
| demo.customer.b | Lê Ngọc Linh | HD-DEMO-008 |

### Danh sách thành viên theo hợp đồng

| Hợp đồng | Mã thành viên | Họ tên / quan hệ |
| --- | --- | --- |
| HD-DEMO-001 | MB-DEMO-001-SELF | Nguyễn Văn An / SELF |
| HD-DEMO-001 | MB-DEMO-001-SPOUSE | Trần Thu Hà / SPOUSE |
| HD-DEMO-001 | MB-DEMO-001-CHILD | Nguyễn Gia Bảo / CHILD |
| HD-DEMO-002 | MB-DEMO-002-SELF | Nguyễn Văn An / SELF |
| HD-DEMO-003 | MB-DEMO-003-SELF | Nguyễn Văn An / SELF |
| HD-DEMO-004 | MB-DEMO-004-SELF | Nguyễn Văn An / SELF |
| HD-DEMO-005 | MB-DEMO-005-SELF | Nguyễn Văn An / SELF |
| HD-DEMO-006 | MB-DEMO-006-SELF | Nguyễn Văn An / SELF |
| HD-DEMO-007 | MB-DEMO-007-SELF | Nguyễn Văn An / SELF |
| HD-DEMO-008 | MB-DEMO-008-SELF | Lê Ngọc Linh / SELF |

Thời hạn bảo hiểm của mỗi thành viên trong bộ mẫu trùng với thời hạn hợp đồng tương ứng. Tên người được bảo hiểm trên chứng từ phải khớp thành viên được chọn; không mặc định mọi chứng từ đều mang tên bên mua bảo hiểm.

Số định danh DEMO-ID là dữ liệu giả, không phải CCCD 12 chữ số. Hai tài khoản mẫu ban đầu chưa có mật khẩu và chưa kích hoạt; backend cần cấu hình đăng nhập trước khi sử dụng qua giao diện thật.

## Hợp đồng hợp lệ và có khai báo y tế

Hai trường hợp tham chiếu cho hồ sơ đáp ứng điều kiện hợp đồng

### HD-DEMO-001 - Gia đình và bệnh thông thường

| Thông tin | Nội dung |
| --- | --- |
| Bên mua / tài khoản | Nguyễn Văn An / demo.customer.a |
| Người được bảo hiểm chính | MB-DEMO-001-SELF / Nguyễn Văn An |
| Thời hạn hợp đồng | 01/01/2026 đến 31/12/2026 |
| Mốc đủ chờ 30 / 365 ngày | 31/01/2026 / 01/01/2027 |
| Trạng thái ngày 15/10/2026 | ACTIVE |
| Thành viên bổ sung | Trần Thu Hà (vợ) và Nguyễn Gia Bảo (con); mã chi tiết ở trang danh sách thành viên. |

Hợp đồng có hiệu lực từ 01/01/2026. Với ngày khám 15/10/2026 và mã J00, J02.9 hoặc J06.9 trong cấu hình demo, sự kiện đã vượt mốc chờ 30 ngày. Có thể dùng cho cả hồ sơ Ngoại trú và Nội trú; loại điều trị được chọn khi tạo yêu cầu.

Kết quả kiểm tra dự kiến: Đạt kiểm tra thời hạn, trạng thái và thời gian chờ thông thường khi chọn đúng thành viên. Nếu các quy tắc khác cũng đạt, hồ sơ vào Tab 3 để nhân viên duyệt điều kiện; chưa tự phê duyệt tiền hoặc thanh toán.

### HD-DEMO-002 - Bệnh đặc biệt đã khai báo

| Thông tin | Nội dung |
| --- | --- |
| Bên mua / tài khoản | Nguyễn Văn An / demo.customer.a |
| Người được bảo hiểm chính | MB-DEMO-002-SELF / Nguyễn Văn An |
| Thời hạn hợp đồng | 01/01/2025 đến 31/12/2027 |
| Mốc đủ chờ 30 / 365 ngày | 31/01/2025 / 01/01/2026 |
| Trạng thái ngày 15/10/2026 | ACTIVE |
| Tờ khai y tế | I10 và E11.9, ngày khai báo 01/01/2025; nguồn SEED:CONTRACTS:V1. |

Hợp đồng có hiệu lực từ 01/01/2025 nên tại ngày sự kiện đã đủ 365 ngày. Bộ dữ liệu có hai bản khai y tế cho đúng thành viên MB-DEMO-002-SELF, dùng để tra cứu I10 hoặc E11.9 trên chứng từ.

Kết quả kiểm tra dự kiến: Đạt điều kiện thời gian chờ đặc biệt và tìm thấy bản khai mẫu khi mã bệnh tương ứng. Việc có khai báo không tự bảo đảm mọi quyền lợi được hưởng; nhân viên vẫn kiểm tra đầy đủ hồ sơ.

## Hợp đồng chưa đủ thời gian chờ

Phân biệt thời hạn hợp đồng với thời gian chờ của nhóm bệnh

### HD-DEMO-003 - Chưa đủ chờ thông thường

| Thông tin | Nội dung |
| --- | --- |
| Bên mua / tài khoản | Nguyễn Văn An / demo.customer.a |
| Người được bảo hiểm chính | MB-DEMO-003-SELF / Nguyễn Văn An |
| Thời hạn hợp đồng | 01/10/2026 đến 30/09/2027 |
| Mốc đủ chờ 30 / 365 ngày | 31/10/2026 / 01/10/2027 |
| Trạng thái ngày 15/10/2026 | ACTIVE |
| Số ngày từ hiệu lực đến sự kiện | 14 ngày. |

Ngày khám 15/10/2026 nằm trong thời hạn bảo hiểm, nhưng mới 14 ngày kể từ 01/10/2026. Khi thử J00, J02.9 hoặc J06.9, hồ sơ chưa đạt mốc 31/10/2026 theo cấu hình chờ 30 ngày.

Kết quả kiểm tra dự kiến: Rule 2.1 ghi ERR_WAITING_PERIOD_COMMON. Nếu không có lỗi chứng từ ưu tiên cao hơn, hồ sơ vào Tab 1 chờ nhân viên xác nhận từ chối. Trạng thái ACTIVE không đồng nghĩa đã qua thời gian chờ.

### HD-DEMO-004 - Chưa đủ chờ đặc biệt

| Thông tin | Nội dung |
| --- | --- |
| Bên mua / tài khoản | Nguyễn Văn An / demo.customer.a |
| Người được bảo hiểm chính | MB-DEMO-004-SELF / Nguyễn Văn An |
| Thời hạn hợp đồng | 01/06/2026 đến 31/05/2027 |
| Mốc đủ chờ 30 / 365 ngày | 01/07/2026 / 01/06/2027 |
| Trạng thái ngày 15/10/2026 | ACTIVE |
| Số ngày từ hiệu lực đến sự kiện | 136 ngày. |

Hợp đồng có hiệu lực từ 01/06/2026. Tại ngày 15/10/2026, hồ sơ đã vượt thời gian chờ 30 ngày nhưng chưa đến mốc 01/06/2027 dành cho nhóm SPECIAL. Dùng I10 hoặc E11.9 để kiểm thử trường hợp này.

Kết quả kiểm tra dự kiến: Rule 2.2 ghi ERR_WAITING_PERIOD_SPECIAL khi hồ sơ thuộc nhóm đặc biệt. Nếu chọn bệnh thông thường thì không dùng kết luận này. Không cộng thời gian chờ 30 ngày và 365 ngày thành một thời gian mới.

## Hợp đồng hết hạn và tạm ngưng

Kiểm tra trạng thái theo ngày khám hoặc ngày nhập viện

### HD-DEMO-005 - Hết hạn trước sự kiện

| Thông tin | Nội dung |
| --- | --- |
| Bên mua / tài khoản | Nguyễn Văn An / demo.customer.a |
| Người được bảo hiểm chính | MB-DEMO-005-SELF / Nguyễn Văn An |
| Thời hạn hợp đồng | 01/01/2025 đến 30/09/2026 |
| Mốc đủ chờ 30 / 365 ngày | 31/01/2025 / 01/01/2026 |
| Lịch sử trạng thái | ACTIVE: 01/01/2025 đến 30/09/2026. EXPIRED: từ 01/10/2026; chưa có ngày kết thúc trong seed. |

Ngày sự kiện 15/10/2026 nằm sau ngày hết hạn 30/09/2026. Dù đã đủ thời gian chờ về mặt số ngày, sự kiện không nằm trong thời hạn bảo hiểm và trạng thái tại ngày sự kiện là EXPIRED.

Kết quả kiểm tra dự kiến: Ghi ERR_POLICY_INACTIVE (Rule 1.1) và ERR_DATE_OUT_OF_COVERAGE (Rule 1.3). Lưu cả hai lỗi, không chỉ lưu một lý do. Nếu chứng từ đầy đủ, hồ sơ vào Tab 1 để nhân viên kiểm tra và xác nhận.

### HD-DEMO-006 - Tạm ngưng trong thời hạn

| Thông tin | Nội dung |
| --- | --- |
| Bên mua / tài khoản | Nguyễn Văn An / demo.customer.a |
| Người được bảo hiểm chính | MB-DEMO-006-SELF / Nguyễn Văn An |
| Thời hạn hợp đồng | 01/01/2026 đến 31/12/2026 |
| Mốc đủ chờ 30 / 365 ngày | 31/01/2026 / 01/01/2027 |
| Lịch sử trạng thái | ACTIVE: 01/01/2026 đến 30/09/2026. SUSPENDED: 01/10/2026 đến 31/12/2026. |

Ngày sự kiện nằm giữa ngày hiệu lực và ngày hết hạn nhưng rơi vào giai đoạn tạm ngưng. Đây là trường hợp giúp phân biệt việc kiểm tra khoảng ngày ở Policy với việc kiểm tra PolicyStatusPeriod.

Kết quả kiểm tra dự kiến: Rule 1.3 đạt về khoảng thời hạn, nhưng Rule 1.1 ghi ERR_POLICY_INACTIVE vì trạng thái tại ngày sự kiện là SUSPENDED. Nếu đổi ngày sự kiện sang trước 01/10/2026, phải tra lại trạng thái theo ngày mới.

## Hợp đồng cần kiểm tra bệnh sử và quyền truy cập

Hai tình huống dành cho thẩm định bổ sung và phân quyền khách hàng

### HD-DEMO-007 - Chưa có khai báo bệnh sử mẫu

| Thông tin | Nội dung |
| --- | --- |
| Bên mua / tài khoản | Nguyễn Văn An / demo.customer.a |
| Người được bảo hiểm chính | MB-DEMO-007-SELF / Nguyễn Văn An |
| Thời hạn hợp đồng | 01/01/2025 đến 31/12/2027 |
| Mốc đủ chờ 30 / 365 ngày | 31/01/2025 / 01/01/2026 |
| Trạng thái ngày 15/10/2026 | ACTIVE |
| Dữ liệu khai báo y tế | Không có bản HealthDeclaration được tạo cho hợp đồng này trong seed. |

Hợp đồng đủ thời gian chờ 365 ngày. Khi chứng từ ghi I10 hoặc E11.9, backend dùng dữ liệu bệnh sử để kiểm tra Rule 2.4. Bộ mẫu cố ý không tạo tờ khai cho thành viên của hợp đồng 007 để phân biệt với hợp đồng 002.

Kết quả kiểm tra dự kiến: Nếu kích hoạt cảnh báo nghi ngờ bệnh có sẵn/chưa khai báo theo quy tắc demo, gắn REVIEW_PRE_EXISTING_DISEASE và chuyển Tab 3 nếu không có vấn đề ưu tiên cao hơn. Không có bản khai không tự chứng minh gian lận hoặc bệnh đã xuất hiện trước khi tham gia.

### HD-DEMO-008 - Thuộc khách hàng khác

| Thông tin | Nội dung |
| --- | --- |
| Bên mua / tài khoản | Lê Ngọc Linh / demo.customer.b |
| Người được bảo hiểm chính | MB-DEMO-008-SELF / Lê Ngọc Linh |
| Thời hạn hợp đồng | 01/01/2026 đến 31/12/2026 |
| Mốc đủ chờ 30 / 365 ngày | 31/01/2026 / 01/01/2027 |
| Trạng thái ngày 15/10/2026 | ACTIVE |
| Chủ sở hữu | demo.customer.b; khách hàng A không được xem hoặc nộp hồ sơ bằng hợp đồng này. |

Người được bảo hiểm chính là Lê Ngọc Linh. Dùng hợp đồng này để kiểm tra danh sách hợp đồng theo tài khoản và đối chiếu thành viên. MB-DEMO-008-SELF không thuộc hợp đồng 001; MB-DEMO-001-SELF không thuộc hợp đồng 008.

Kết quả kiểm tra dự kiến: Backend phải chặn truy cập không đúng chủ sở hữu ngay từ API. Rule 1.2 kiểm tra đúng thành viên trong hợp đồng khi xét hồ sơ, nhưng không thay thế cơ chế phân quyền. Không để lộ thông tin người khác chỉ để hiển thị cảnh báo.

## Cách dùng bộ hợp đồng khi chạy demo

Dữ liệu chuẩn để tạo chứng từ mẫu và kiểm tra backend

### Ví dụ một hồ sơ có thông tin khớp

| Trường | Giá trị tham chiếu |
| --- | --- |
| Khách hàng / hợp đồng | demo.customer.a / HD-DEMO-001 |
| Mã thành viên / họ tên | MB-DEMO-001-SELF / Nguyễn Văn An |
| Số định danh giả lập | DEMO-ID-A001 |
| Loại hình / ngày khám | Ngoại trú / 15/10/2026 |
| Mã chẩn đoán trên chứng từ | J02.9 |
| Bộ chứng từ cần chuẩn bị | Hóa đơn + bảng kê chi phí + đơn thuốc. |

Với Nội trú, thay đơn thuốc bằng giấy ra viện, khai ngày nhập viện và ngày xuất viện hợp lệ. Loại hình điều trị là dữ liệu của yêu cầu bồi thường, không bị cố định vào từng hợp đồng mẫu.

### Nguyên tắc so khớp và phân luồng

Backend đối chiếu số hợp đồng, mã thành viên, họ tên và số định danh; kiểm tra trạng thái đúng ngày sự kiện, thời hạn và thời gian chờ; sau đó tổng hợp với kết quả OCR và các quy tắc chứng từ. Mã tự tăng PolicyId/PolicyMemberId dùng nội bộ, không thay cho mã in trên giấy tờ.

Nếu một hồ sơ có nhiều lỗi, lưu toàn bộ kết quả nhưng chọn một tab chính theo PDF: thiếu/lỗi chứng từ vào Tab 2 trước; sau đó vi phạm điều kiện hoặc trùng hóa đơn vào Tab 1; còn cảnh báo hoặc hồ sơ sạch vào Tab 3. Chỉ sau duyệt điều kiện mới chuyển Tab 4 để nhập tiền và thanh toán mô phỏng.

Mã bệnh ngoài danh mục hoặc dữ liệu chưa đọc được không được mặc định là hợp lệ. Tên hoặc mã thành viên sai trên chứng từ cần được lưu rõ giá trị lệch và nguồn tương ứng; không chỉnh hợp đồng để khớp một kết quả OCR sai.

### Phạm vi dữ liệu chưa được mô tả

Bộ hợp đồng không chứa phí bảo hiểm, hạn mức, tỷ lệ đồng chi trả, ngân hàng thụ hưởng hoặc số tiền được duyệt. Không tự suy ra các giá trị này từ tình huống hợp đồng. Thông tin ngân hàng nằm ở bản khai hồ sơ; số tiền duyệt được xác định tại Tab 4 theo luồng hệ thống.

Tài liệu mô tả đúng dữ liệu trong seed, không xác nhận seed đã được chạy trên database nghiệp vụ. Ngày tham chiếu 15/10/2026 là dữ liệu kiểm thử cố định; khi đổi ngày khám phải tính lại trạng thái, hiệu lực và các mốc chờ.
