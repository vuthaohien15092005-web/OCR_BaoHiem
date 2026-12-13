# OCR_BaoHiem – bản cuối kỳ (nhánh `CK-AI-Demo`)

Nhánh này được tách từ `Leo` và đã gộp bản Leo mới nhất (`a7f8c43`: sửa chi trả từng phần, tăng tốc OCR bằng nhóm tiến trình thường trú, 12 bộ chứng từ demo), nên giữ toàn bộ chức năng của `Leo`.
Sáu phần làm thêm cho buổi demo cuối kỳ:

| # | Phần làm thêm | Công nghệ | Kết quả đo |
|---|---|---|---|
| 1 | Lượt AI khôi phục dấu tiếng Việt sau OCR | VietOCR (CNN VGG + seq2seq, PyTorch) chạy **cục bộ**, không gọi API ngoài | Trường chữ tiếng Việt đúng tuyệt đối: 82,1% → **100%** (39 trường, 9 ảnh); 0 thay đổi ở số tiền, ngày, mã |
| 2 | Cảnh báo trục lợi trong màn thẩm định | Luật F1–F4 + học máy không giám sát **Isolation Forest** (tự viết, không thư viện) | Danh mục mô phỏng 1.441 hồ sơ: bắt 23/32 hồ sơ gài sẵn, cảnh báo nhầm 1,9% |
| 3 | Bảng điều hành cho quản lý | Truy vấn tổng hợp SQL Server, biểu đồ HTML/CSS | Hồ sơ theo trạng thái, phân luồng tự động, tỷ lệ bổ sung, hiệu quả OCR + AI, danh sách cần chú ý |
| 4 | Chụp chứng từ bằng điện thoại, kiểm tra ảnh mờ ngay trên máy | Camera `capture`, độ nét Laplacian trên canvas, chạy qua mạng LAN | Ảnh quá mờ bị chặn trước khi gửi, ảnh hơi mờ/tối được nhắc chụp lại |
| 5 | Đối chiếu hóa đơn với API thuế (mô phỏng) + mã QR hóa đơn điện tử | API thuế trả trạng thái **và tổng tiền gốc**; QR (OpenCV, không thêm thư viện) cấp đúng 4 khóa tra cứu | Tổng tiền in khác dữ liệu thuế → Rule 4.2 chuyển thẩm định; 3/3 ảnh QR mẫu giải mã được; QR chỉ là link tra cứu → hiện tên miền, hướng dẫn nộp XML |
| 6 | Trợ lý hồ sơ (chatbot) cho khách hàng | Mô hình TF-IDF + cosine kNN tiếng Việt tự huấn luyện trên máy chủ, **không gọi API LLM** | Bộ câu giữ lại 46 câu chưa gặp: trả lời đúng 65,2%, hỏi lại 30,4%, hiểu sai chỉ 4,3%; chỉ trả lời từ hồ sơ của chính khách |

Ngoài ra sửa lỗi phân luồng **S05**: hợp đồng tạm ngưng nhưng ảnh mờ trước đây bị chuyển "Cần bổ sung" (bắt khách chụp lại vô ích), nay chuyển "Từ chối tự động" (nhân viên vẫn xác nhận). Đánh giá đầu–cuối 40 tình huống: 39/40 → **40/40**.

## 1. Cài đặt thêm (một lần, trên máy Windows đã chạy được bản Leo)

```bat
git fetch origin
git checkout CK-AI-Demo
npm run setup:db                       :: chạy thêm script 16_tax_invoice_details.sql (API thuế có tổng tiền)
node demo-files/seed-demo.js           :: đăng ký hóa đơn 12 bộ demo vào API thuế mô phỏng
node demo-files/seed-history.js        :: 49 hồ sơ lịch sử cho Bảng điều hành và cảnh báo trục lợi
npm run setup:ai
```

`setup:ai` cài PyTorch bản CPU + VietOCR vào `.venv` và tải trọng số `vgg_seq2seq.pth` (~90 MB, kiểm tra SHA-256) vào `ocr/models/vietocr/`. Sau đó OCR chạy hoàn toàn offline.
Không cài cũng được: hệ thống tự bỏ qua lượt AI và chạy như bản Leo. Tắt chủ động bằng `set OCR_AI=0`.

Khởi động như cũ (`dev.bat`). Khi máy chủ khởi động, mỗi tiến trình OCR thường trú (của bản Leo, mặc định 2–4 tiến trình) nạp sẵn Tesseract và mô hình AI, nên hồ sơ không phải chờ nạp mô hình; mỗi tệp ~3–5 giây trên máy 2 nhân. Mỗi tiến trình dùng thêm khoảng vài trăm MB RAM cho mô hình; máy yếu có thể đặt `set OCR_WORKERS=2`. Số luồng PyTorch mỗi tiến trình: `OCR_TORCH_THREADS` (mặc định 2).

Chạy cho điện thoại cùng Wi-Fi: `dev-lan.bat` (in ra địa chỉ `http://<IP-máy>:4173/login/`). Nếu điện thoại không vào được, cho phép Node.js qua Windows Firewall (Private network).

## 2. Kịch bản demo đề xuất (~8 phút, chỉ trình bày phần mới)

1. **Chụp chứng từ trực tiếp** (điện thoại, tài khoản khách hàng): mục Hóa đơn → *Chụp ảnh bằng điện thoại*. Cố tình chụp rung tay → hệ thống chặn ngay, hiện độ nét và hướng dẫn chụp lại. Chụp lại rõ → lưu, gửi hồ sơ.
2. **OCR + AI** (máy tính, tài khoản nhân viên): mở hồ sơ vừa gửi → tab *Kết quả OCR*. Khung "AI VietOCR" liệt kê các từ được khôi phục dấu (ví dụ `hong → họng`, `MO PHONG → MÔ PHỎNG`, `nghiém → nghiệm`). Nhấn mạnh: AI chỉ được *thêm* dấu, không được đổi chữ số hay ký tự gốc.
3. **Cảnh báo trục lợi**: tab *Tổng quan* → khối "Cảnh báo trục lợi". Mở hồ sơ khai số tiền lớn bất thường: luật F1–F4 không bắt được, Isolation Forest chấm 0,7x > ngưỡng 0,65 và giải thích "Số tiền gấp ~24 lần trung vị của cùng cơ sở y tế".
4. **Bảng điều hành**: menu *Bảng điều hành* → các chỉ số tự động hóa, OCR + AI, danh sách hồ sơ cần chú ý (gắn nhãn F1–F4 / ML), bấm *Mở* để vào hồ sơ.
5. **Hóa đơn bị sửa số tiền**: nộp hồ sơ dùng ảnh `test-data/qr/hoa-don-qr-lech-tong-tien.png` (hóa đơn số 00010006; chữ in 2.500.000 ₫, mã QR và API thuế mô phỏng đều ghi 2.100.000 ₫). Kết quả: Rule 4.2 "tổng tiền trên chứng từ khác dữ liệu cơ quan thuế" → Chờ thẩm định; tab *Kết quả OCR* hiện khung đỏ lệch tổng tiền; tab *Tổng quan* có cảnh báo F5. So với `hoa-don-qr-khop.png` (số 00010001): khớp 7/7, Rule 4.2 đạt.
6. **Trợ lý hồ sơ** (điện thoại, tài khoản khách hàng): nút *Trợ lý hồ sơ* góc phải dưới. Hỏi gõ không dấu "ho so cua toi den dau roi", rồi "còn bao nhiêu tiền chưa nhận?": trợ lý trả lời đúng hồ sơ, số tiền đợt 1/đợt 2, che số tài khoản.
7. **Chi trả 2 đợt** (đã có ở Leo) nếu còn thời gian.

Dữ liệu cho bước 3–4: chạy `node demo-files/seed-history.js` (49 hồ sơ lịch sử, 4 hồ sơ gài sẵn F1/F2/F4/học máy; chi tiết trong `demo-files/README.md`). Chạy `--plan` để xem trước mà không cần CSDL.

### Diễn tập nộp hồ sơ và thẩm định

Dùng bản sao dự án, tài khoản mẫu, cơ sở dữ liệu demo riêng và cổng riêng để bản Leo tiếp tục hoạt động. Trên bản sao, dùng `npm run test:integration` để kiểm tra luồng đăng nhập, tải chứng từ, nộp hồ sơ, mở hồ sơ thẩm định và yêu cầu bổ sung. Bộ kiểm thử dùng các tài khoản mẫu do `npm run setup:db` tạo và phải trỏ vào cơ sở dữ liệu demo riêng.

| Lượt diễn tập | Tệp hóa đơn trong `test-data/qr/` | Kết quả cần quan sát ở màn nhân viên |
|---|---|---|
| QR khớp | `hoa-don-qr-khop.png` | Tổng tiền in và QR cùng 2.500.000 ₫. Không có cảnh báo F5 cho hóa đơn này. |
| QR lệch | `hoa-don-qr-lech-tong-tien.png` | Chữ in 2.500.000 ₫, QR 2.100.000 ₫. Tab Kết quả OCR hiển thị cả hai giá trị và hồ sơ có cảnh báo F5 khi cả hai giá trị được đọc. |

Hai ảnh dùng chung mã hóa đơn mô phỏng. Chạy trên hai cơ sở dữ liệu demo sạch hoặc khôi phục cùng bản chụp dữ liệu demo trước lượt thứ hai để quy tắc trùng hóa đơn không ảnh hưởng phép so sánh. Với mỗi lượt, đăng nhập vai khách hàng, đính kèm hóa đơn cùng bảng kê và đơn thuốc mẫu, nộp hồ sơ, ghi lại mã hồ sơ. Đăng nhập vai nhân viên, mở đúng mã ở danh sách thẩm định, kiểm tra QR và gửi yêu cầu bổ sung cho hồ sơ thử. Quay lại tài khoản khách hàng để xác nhận thông báo bổ sung.

Khi trình bày VietOCR, mở khung **AI VietOCR** trong tab **Kết quả OCR** để xem từng cặp chữ trước và sau. Ví dụ minh họa: `hong → họng`, `MO PHONG → MÔ PHỎNG`. Để đo lại, chạy `tools/eval/ocr_batch.py` hai lần trên cùng bộ ảnh, với `OCR_AI=0` và `OCR_AI=1`, vào hai thư mục kết quả riêng. Dùng `tools/eval/text_acc.py` với hai tệp `ocr_results.json` để báo cáo số trường chữ đúng trên tổng số trường, thời gian trung bình và các trường số tiền, ngày hoặc mã bị thay đổi.
## 3. Cách hoạt động

### 3.1 Lượt AI VietOCR (`ocr/ai_reader.py`)
1. Tesseract vẫn tìm dòng và đọc trước (như Leo).
2. Mỗi dòng được tách thành các đoạn chữ theo khoảng trống (ô bảng), bỏ số thứ tự và viền `|`.
3. VietOCR đọc lại từng đoạn từ chính điểm ảnh đó (theo lô 16 đoạn, giới hạn 6 giây/trang).
4. Ghép an toàn: sau khi bỏ dấu và hoa/thường, hai cách đọc phải **trùng từng ký tự**; mỗi ký tự chỉ nhận bản của AI khi AI *thêm* thông tin dấu (`o→ọ`, `Ơ→Ở`, `é→ệ`), không nhận khi AI bỏ dấu (`Ẫ→Â`) hay đổi dấu ngang hàng (`ẩ→ầ`).
5. Kết quả lưu trong `RawResultJson.ai` (số từ đã sửa, danh sách thay đổi, thời gian), hiển thị ở màn nhân viên và bảng điều hành. `EngineVersion` ghi thêm `+VietOCR/vgg_seq2seq`.

### 3.2 Cảnh báo trục lợi (`backend/fraud-signals.js`, `backend/anomaly.js`, `backend/fraud.js`)
- **Luật**: F1 một tài khoản nhận tiền cho ≥ 3 người/365 ngày; F2 cơ sở y tế có hồ sơ 30 ngày ≥ max(6, 3× bình quân 90 ngày trước); F3 điều trị trong 0–7 ngày sau khi hết thời gian chờ; F4 ≥ 3 hồ sơ/30 ngày của cùng người.
- **Học máy**: Isolation Forest 150 cây, mẫu 256, seed cố định (cùng dữ liệu → cùng điểm). 5 đặc trưng: số tiền (log), số người dùng chung tài khoản, mức tăng hồ sơ của cơ sở y tế, số tiền so với trung vị cùng cơ sở, số hồ sơ/30 ngày. Chỉ dùng hồ sơ trước ngày sự kiện để tính đặc trưng. Ngưỡng 0,65.
- Chỉ đọc, không đổi trạng thái hồ sơ; cảnh báo dùng để ưu tiên thẩm định, không kết luận gian lận.
- API: `GET /api/staff/claims/:CLM/fraud`, `GET /api/staff/dashboard` (chỉ nhân viên).

### 3.3 Kiểm tra ảnh trên điện thoại (`customer/customer.js`)
Độ nét = phương sai Laplacian 4 lân cận trên ảnh xám thu về cạnh dài 1000 px. Ngưỡng hiệu chỉnh bằng cách làm mờ dần bảng kê mẫu và chạy OCR: < 25 không còn đọc được trường quan trọng → chặn; 25–120 bắt đầu mất trường → nhắc; độ sáng trung bình < 60 → nhắc chụp nơi đủ sáng.
Qua `http://<IP-LAN>` trình duyệt không có `crypto.subtle`/`crypto.randomUUID`; mã đã có phương án thay thế (máy chủ vẫn kiểm tra trùng hóa đơn).

### 3.4 API thuế (mô phỏng) và mã QR hóa đơn điện tử (`backend/mock-tax.js`, `ocr/qr_reader.py`)
- **API thuế là nguồn phân xử.** Tra cứu bằng 4 khóa (mã số thuế, mẫu số, ký hiệu, số hóa đơn); bản mô phỏng trả trạng thái (hợp lệ/hủy/thay thế/không tồn tại) và, khi có, **tổng tiền gốc + tên người bán** (bảng `MockTaxInvoiceDetail`, script `16_tax_invoice_details.sql`; bảng riêng để các lệnh thêm dữ liệu cũ của nhóm vẫn chạy). Rule 4.2 không đạt khi tổng tiền đọc trên hóa đơn khác tổng tiền gốc → Chờ thẩm định (không tự từ chối).
- **QR/XML dùng để lấy đúng khóa tra cứu.** OCR sai một ký tự ở số hóa đơn là tra cứu không ra; khi mã QR có dữ liệu, các khóa lấy từ QR. File XML hóa đơn điện tử (đã hỗ trợ từ bản Leo) đọc chính xác tuyệt đối nên được khuyến khích.
- Thực tế, nhiều phiếu bệnh viện chỉ có QR **dẫn tới trang tra cứu cần đăng nhập** (ví dụ hd.hmuh.vn): hệ thống ghi tên miền, hiện nút mở cho nhân viên (không tự mở, không tự đăng nhập), không đổi trường nào; cổng khách hàng và trợ lý hướng dẫn tải file XML từ trang đó.
- Kết nối API thuế thật cần thỏa thuận với cơ quan thuế/đơn vị trung gian; trang tra cứu công khai có captcha. Trong bài là mô phỏng.

#### Đọc mã QR
- Với chứng từ loại Hóa đơn, worker tìm mã QR trên ảnh gốc (thử nhiều tỷ lệ và bản nhị phân hóa, ~0,1–0,4 giây).
- Nội dung QR khác nhau theo nhà cung cấp hóa đơn; bộ phân tích nhận dạng có nhãn: `khóa=giá trị`, URL tra cứu, JSON, chuỗi ID–độ dài–giá trị (cấu trúc theo QĐ 1450/QĐ-TCT; bảng ID trong `TLV_IDS` là của dự án, cần thay theo nhà cung cấp thật). Chuỗi không có nhãn: không đoán.
- Đối chiếu: OCR thiếu → điền từ QR; OCR trùng QR → đánh dấu đã xác thực; khóa tra cứu khác QR → dùng QR; **tổng tiền khác QR → giữ số in** để API thuế phân xử; mọi chỗ lệch thêm cảnh báo `QR_MISMATCH` và tín hiệu trục lợi **F5**.
- Ảnh mẫu tạo bằng `test-data/qr/generate.py` (dữ liệu mô phỏng).

### 3.5 Trợ lý hồ sơ (`backend/assistant.js`, `customer/assistant.js`)
- 11 ý định (tình trạng, cần bổ sung, chi trả, lý do từ chối, giấy tờ cần chuẩn bị, thời gian chờ, cách chụp ảnh, **hóa đơn điện tử XML**, gặp nhân viên, chào, cảm ơn), ~90 câu mẫu.
- Mô hình: bỏ dấu → từ đơn + cặp từ → TF-IDF → cosine với câu mẫu, điểm ý định = trung bình 2 câu gần nhất; dưới 0,2 hoặc hai ý định dẫn đầu chênh dưới 0,03 thì hỏi lại kèm gợi ý.
- Câu trả lời lấy từ `claims.list` của chính khách hàng (`POST /api/assistant`, chỉ tài khoản khách hàng). Hồ sơ "Từ chối tự động" chưa được nhân viên xác nhận vẫn báo là "đang thẩm định"; số tài khoản chỉ hiện 4 số cuối.
- Bộ 40 câu trong `backend/assistant-test.js` đã được dùng để chỉnh câu mẫu và ngưỡng (37/40 → 40/40), nên **không** dùng làm số liệu độ chính xác.
- **Số liệu báo cáo** lấy từ bộ giữ lại `tools/eval/assistant-holdout.js`: 46 câu mới (có dấu, không dấu, viết tắt) viết sau khi chốt mô hình, đo một lần: trả lời đúng **30/46 = 65,2%**, hỏi lại 14/46 = 30,4%, **hiểu sai chỉ 2/46 = 4,3%**. Nếu bỏ cơ chế hỏi lại thì đúng 38/46 = 82,6% nhưng các câu sai sẽ bị trả lời sai ý. Trợ lý được thiết kế thận trọng: không chắc thì hỏi lại kèm gợi ý.
- Cải thiện thật cần câu hỏi thật của khách (nhật ký sau khi chạy thử), rồi viết bộ giữ lại mới; không chỉnh theo bộ 46 câu này.

## 4. Kết quả đo (tái lập được)

| Phép đo | Lệnh | Leo | CK-AI-Demo |
|---|---|---|---|
| Trường chữ tiếng Việt đúng tuyệt đối (họ tên, chẩn đoán, cơ sở y tế, tên dòng chi phí) | `tools/eval/text_acc.py` | 32/39 = 82,1% | **39/39 = 100%** |
| Thay đổi ở số tiền/ngày/mã do AI | so sánh 12 kết quả OCR | – | **0** |
| Phân luồng đầu–cuối, 40 tình huống × 4 điều kiện ảnh | `tools/eval/route_eval.js` | 39/40 | **40/40** |
| Thời gian OCR/tệp (máy 2 nhân, tiến trình thường trú) | `backend/ocr.js` | ~1,3 s | ~3–4 s (lần đầu +5 s nạp mô hình) |
| Danh mục mô phỏng 1.441 hồ sơ: hồ sơ gài sẵn bị phát hiện | `npm run sim:fraud` | luật: 18/32 | luật + ML: **23/32** (ML bắt 5/5 ca khai khống mà luật bỏ sót) |
| Hồ sơ bình thường bị cảnh báo nhầm | như trên | 20/1.409 = 1,4% | 27/1.409 = 1,9% |
| Ảnh hóa đơn có QR giải mã được (thẳng, chụp nghiêng tối, lệch tiền) | `ocr/test_qr.py` | – | 3/3, phát hiện 1/1 ca lệch |
| Tổng tiền in khác API thuế → thẩm định | `backend/rules-test.js` | – | có (Rule 4.2) |
| Trợ lý trên bộ câu giữ lại (46 câu chưa gặp) | `tools/eval/assistant-holdout.js` | – | đúng 65,2% · hỏi lại 30,4% · hiểu sai 4,3% |

Lưu ý trung thực: dữ liệu là chứng từ và danh mục **mô phỏng**; kiểu S5 (khai khống số tiền) được gài để kiểm tra phần học máy. Kết quả cho thấy hai lớp bổ sung nhau, chưa phải độ chính xác trên dữ liệu thật.

## 5. Kiểm thử

```bat
npm run test:ck          :: 83 luật nghiệp vụ, quyền lợi, 12 tín hiệu, 6 mô hình, 11 dịch vụ trục lợi, 18 trợ lý, 5 API thuế
npm run test:ai          :: 14 ca an toàn của lượt AI (không cần mô hình)
npm run test:qr          :: 18 ca mã QR hóa đơn
node tools/eval/assistant-holdout.js  :: đo trợ lý trên bộ câu giữ lại
npm run test:ocr:parser  :: 34 ca trích xuất (như Leo)
npm run test:ocr:images  :: 11 ca ảnh điện thoại (như Leo, nay có lượt AI)
```

Đánh giá OCR đầu–cuối (cần ảnh trong `test-data/chung-tu-ngoai-tru`):

```bat
.venv\Scripts\python.exe tools\eval\ocr_batch.py . %CD%\tools\eval\out
node tools\eval\route_eval.js . tools\eval\out
```

## 6. Tệp mới / thay đổi

- Mới: `ocr/qr_reader.py`, `ocr/test_qr.py`, `test-data/qr/*`, `backend/assistant.js`, `backend/assistant-test.js`, `customer/assistant.js`, `ocr/ai_reader.py`, `ocr/setup_ai.py`, `ocr/test_ai_reader.py`, `ocr/requirements-ai.txt`, `backend/fraud.js`, `backend/fraud-signals.js`, `backend/anomaly.js`, `backend/*-test.js` (3 tệp), `tools/fraud-simulate.js`, `tools/eval/*`, `dev-lan.bat`, `README-CK.md`.
- Sửa: `ocr/worker.py` (gọi lượt AI, chế độ thường trú `--serve`), `backend/ocr.js` (tiến trình thường trú, trạng thái AI), `backend/rule-logic.js` (S05), `backend/staff.js`, `backend/api.js`, `staff/staff.js`, `staff/staff.css`, `index.html` (menu Bảng điều hành), `customer/customer.js`, `customer/customer.css`, `customer/index.html`, `server.js`, `api-store.js`, `package.json`, `backend/rules-test.js`.
- CSDL: thêm bảng `ins.MockTaxInvoiceDetail` (script `16_tax_invoice_details.sql`, `npm run setup:db` tự chạy). Không đổi bảng cũ.
- Dữ liệu demo: `demo-files/seed-history.js` (mới), `demo-files/seed-demo.js` (thêm tổng tiền gốc).

## Tăng tốc web (13/12/2026)
- **Kết nối SQL thường trú:** trước đây mỗi truy vấn mở một tiến trình `powershell.exe` mới (0,5–1 giây/lần), mỗi thao tác trên web cần ít nhất 2 truy vấn và bộ OCR còn tự truy vấn 2 giây một lần. Nay `backend/db.js` giữ sẵn tối đa 6 tiến trình PowerShell (chế độ `sql.ps1 -Pool`), mỗi truy vấn vẫn dùng kết nối riêng nên không ảnh hưởng giao dịch. Biến môi trường: `SQL_POOL=0` quay lại cách cũ, `SQL_POOL=10` tăng số tiến trình.
- **Tệp tĩnh:** JS/CSS/HTML được nén gzip và trình duyệt giữ bản đã tải (ETag, trả 304), staff.js từ 76 KB còn 24 KB.
- **Ảnh điện thoại:** ảnh lớn hơn 3.600 px được thu nhỏ trên máy khách hàng trước khi tải lên (máy chủ OCR cũng thu về 3.600 px), kết quả OCR không đổi.
- **Sửa "Số tiền yêu cầu 0 đ" ở cảnh báo học máy:** cổng khách hàng không còn ô nhập số tiền (ClaimAmount để trống), nên module trục lợi đọc ra 0 đồng và mô hình coi đó là bất thường. Nay số tiền lấy từ tổng tiền OCR đọc trên hóa đơn (ưu tiên giá trị nhân viên đã sửa); khi OCR chưa có kết quả thì số tiền được coi là chưa xác định (gán trung vị danh mục, không dùng để giải thích). Bảng điều hành cũng tính tổng tiền theo cách này.
