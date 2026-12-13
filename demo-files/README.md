# Bộ chứng từ demo

12 bộ chứng từ giả lập, mỗi bộ một số hóa đơn riêng. Mỗi hóa đơn chỉ được chi trả một lần, nên mỗi lần demo dùng một bộ mới.

Chạy một lần sau khi tạo database: `node demo-files/seed-demo.js` (đăng ký các hóa đơn này vào API thuế mô phỏng).

| Bộ | Số hóa đơn | Dùng cho |
|---|---|---|
| bo-01 … bo-10 | 00020001 … 00020010 | Hồ sơ hợp lệ: chi trả đợt 1, bổ sung, chi trả đợt 2 |
| bo-11-thue-da-huy | 00020011 | Hóa đơn đã hủy trên API thuế (bị cảnh báo) |
| bo-12-thue-khong-ton-tai | 00020012 | Hóa đơn không tồn tại trên API thuế (bị cảnh báo) |

Trong mỗi bộ: `1_hoa-don.png` (hóa đơn), `2_bang-ke.png` (bảng kê chi phí), `3_don-thuoc.png` (đơn thuốc), `4_bo-sung_bang-ke.jpg` (bảng kê bổ sung cho đợt 2).

Thông tin khai trên form (tài khoản khách hàng `demo.customer.a`): hợp đồng HD-DEMO-001, người được bảo hiểm Nguyễn Văn An, Ngoại trú, ngày khám 15/10/2026, cơ sở y tế "CƠ SỞ Y TẾ MÔ PHỎNG OCR DEMO", Hà Nội, chẩn đoán "Viêm họng cấp", người nhận Nguyễn Văn An, ngân hàng "Ngân hàng mô phỏng", tài khoản 001234567890.

## Danh mục hồ sơ lịch sử cho Bảng điều hành và cảnh báo trục lợi (nhánh CK-AI-Demo)

Mô hình học máy cần tối thiểu 30 hồ sơ. Chạy một lần: `node demo-files/seed-history.js` (xem trước, không cần CSDL: `--plan`; xóa: `--reset`).

- Tạo 49 hồ sơ `CLM-SEED-0001…0049` (01–12/2026, 6 cơ sở y tế) thuộc tài khoản khóa `seed.portfolio`, nên không hiện ở tài khoản `demo.customer.a/b`. Không có chứng từ/OCR.
- 43 hồ sơ bình thường đã chi trả hoặc từ chối (nằm ở Lịch sử, không vào hàng đợi). 4 hồ sơ gài sẵn ở trạng thái Chờ thẩm định:

| Hồ sơ | Dấu hiệu |
|---|---|
| CLM-SEED-0039 | F1: một tài khoản nhận tiền cho 3 người (kèm F2, học máy) |
| CLM-SEED-0042 | F4: 3 hồ sơ của một người trong 25 ngày |
| CLM-SEED-0048 | F2: phòng khám mới phát sinh 6 hồ sơ trong 3 tuần (kèm học máy) |
| CLM-SEED-0049 | Chỉ học máy bắt: khai 24,5 triệu, gấp ~25 lần mức thường |

- Cảnh báo F5 (chữ in khác mã QR) xuất hiện khi nộp hồ sơ thật với `test-data/qr/hoa-don-qr-lech-tong-tien.png`.
- Lưu ý: các hồ sơ demo thật cùng người, cùng ngày khám 15/10/2026; nộp từ hồ sơ thứ 3 trở đi sẽ có cảnh báo F4 (đúng với luật).
- `--reset` chỉ xóa được khi chưa ai thao tác (OCR, đối chiếu, quyết định) trên hồ sơ CLM-SEED-*.

## Kịch bản demo

1. **Chi trả trọn gói:** khách gửi bộ hợp lệ (file 1–3) → nhân viên `demo.staff` kiểm tra dòng chi phí, chi trả đợt 1 → hồ sơ "Đã chi trả".
2. **Chi trả từng phần:** nhân viên đánh dấu một dòng cần làm rõ, chi trả đợt 1 → khách bấm "Bổ sung hồ sơ", tải `4_bo-sung_bang-ke.jpg` → nhân viên chi trả đợt 2.
3. **Hóa đơn trùng:** gửi lại đúng bộ đã dùng → quy tắc báo "Trùng hóa đơn".
4. **Hóa đơn thuế có vấn đề:** dùng bo-11 hoặc bo-12 → cảnh báo đối soát hóa đơn.
5. **Sai ngày:** khai ngày khám 01/09/2026 → cảnh báo ngày không khớp chứng từ.

Hết bộ? Tạo thêm bằng cách đổi số hóa đơn trong ảnh, rồi thêm số đó vào `seed-demo.js`.
