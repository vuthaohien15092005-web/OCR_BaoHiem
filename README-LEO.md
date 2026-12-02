# Phần mở rộng của Leo: Chi trả từng phần theo dòng hóa đơn

## Bài toán giải quyết

Khách đi khám ở cơ sở y tế **không có bảo lãnh viện phí** phải tự ứng toàn bộ tiền, rồi gửi hồ sơ xin hoàn.
Trước đây chỉ cần thiếu một giấy tờ là cả hồ sơ bị treo, khách chưa nhận được đồng nào.

Phần mở rộng này đổi cách chi trả:
1. OCR đọc **từng dòng** hóa đơn (khám, xét nghiệm, chẩn đoán hình ảnh, thuốc...).
2. Nhân viên xác nhận dòng nào chắc chắn thuộc quyền lợi, dòng nào còn nghi vấn.
3. Hệ thống tính quyền lợi theo hợp đồng và **trả ngay phần chắc chắn (đợt 1)**.
4. Khách chỉ phải bổ sung giấy tờ cho **các dòng nghi vấn**, không nộp lại cả bộ.
5. Sau khi bổ sung và đọc lại, hệ thống **trả nốt phần còn lại (đợt 2)** rồi đóng hồ sơ.

### Ví dụ

Hóa đơn 2.500.000 ₫: khám 300.000, xét nghiệm 700.000, chẩn đoán hình ảnh 900.000, thuốc 600.000.
Hợp đồng giả định: khách tự chịu 20%, trần 1.000.000 ₫ mỗi lần khám ngoại trú.

| Bước | Kết quả |
|---|---|
| Dòng chắc chắn: khám + xét nghiệm = 1.000.000 | Đợt 1 trả ngay **800.000 ₫** |
| Dòng nghi vấn: chẩn đoán hình ảnh, thuốc | Yêu cầu bổ sung đúng 2 dòng này |
| Sau bổ sung | Đợt 2 trả **200.000 ₫** (chạm trần 1.000.000 ₫) |

## Công thức

- Quyền lợi = min( (Tổng dòng đã duyệt × (100 − % đồng chi trả) / 100), trần mỗi lần khám, hạn mức năm còn lại )
- Đợt 2 = Quyền lợi cuối − số đã trả
- Tổng các dòng lệch tổng in trên hóa đơn ≤ 1.000 ₫ thì gắn cờ làm tròn; lệch nhiều hơn thì chặn chi trả.
- Một hóa đơn đã được trả thì không thể được trả lần nữa (chống chi trùng).

## Những gì đã thêm

**Cơ sở dữ liệu**
- `database-design/15_benefits_tranches.sql`: bảng quyền lợi hợp đồng, từ khóa loại trừ, đánh giá từng dòng; đánh số đợt chi trả (1–2); mỗi đợt chỉ ghi nhận thành công một lần.

**Backend**
- `backend/benefit.js`: phân loại dòng và tính quyền lợi.
- `backend/settlement.js`: lấy dòng, xác nhận dòng, chi trả từng đợt, tạo yêu cầu bổ sung đúng dòng nghi vấn.
- API mới: `GET/POST /api/staff/claims/:id/lines`, `POST /api/staff/claims/:id/tranche`.
- Quy tắc phát hiện hóa đơn đã được chi trả.

**OCR**
- Đọc bảng chi tiết từng dòng; `ocr/benchmark.py`, `ocr/measure_lines.py` để đo độ chính xác.
- Bộ ảnh giả lập chụp điện thoại `test-data/realistic/` (chia tập dev/test).
- Kết quả đo trên tập test: trường thông tin đúng 63 → 76/90; đọc sai mà vẫn báo "đã đọc" 7 → 3; dòng chi tiết đúng 104/121.

**Giao diện**
- Đổi tên thành **OCR_BaoHiem**, logo mới, tông trắng – xanh ngọc.
- Nhân viên: bảng tính tiền theo dòng, nút chi trả đợt 1 / đợt 2.
- Khách: thanh tiến độ "Đã nhận … (đợt 1) · Đang chờ …" và danh sách giấy tờ cần bổ sung.

## Kiểm thử

```
npm run check
npm run test:benefit       # 22 ca tính quyền lợi
npm run test:settlement    # 32 ca chi trả từng đợt trên SQL Server
```

Đã chạy trọn một hồ sơ thật trên máy: khách gửi → OCR → đối chiếu 17 quy tắc → đợt 1 800.000 ₫ → khách bổ sung → đợt 2 200.000 ₫ → PAID.

## Giới hạn hiện tại

- Chi trả là **mô phỏng**, không có tiền thật.
- Chưa có bộ ảnh chụp điện thoại thật; ảnh mờ, độ phân giải thấp OCR còn đọc kém.
- Tỷ lệ đồng chi trả và trần quyền lợi là số giả định cho demo.
