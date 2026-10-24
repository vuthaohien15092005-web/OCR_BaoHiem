# Bộ chứng từ mô phỏng để kiểm thử

Ba ảnh PNG được tạo bằng công cụ Imagegen tích hợp. Đây là dữ liệu giả lập cho đồ án, không phải chứng từ y tế hay hóa đơn có giá trị sử dụng thực tế.

## Thông tin nhập trên màn khách hàng

- Hợp đồng: HD-DEMO-001.
- Người được bảo hiểm: Nguyễn Văn An, sinh ngày 15/03/1992; mã thành viên MB-DEMO-001-SELF.
- Loại điều trị: Ngoại trú.
- Ngày sự kiện/ngày khám: 15/10/2026 (ngày thử nghiệm, không phải ngày có sẵn trong hợp đồng).
- Cơ sở y tế: CƠ SỞ Y TẾ MÔ PHỎNG OCR DEMO; tỉnh/thành phố: Hà Nội. Tên cơ sở hoàn toàn giả lập, không thể hiện mạng lưới bệnh viện được bảo hiểm chi trả.
- Chẩn đoán: Viêm họng cấp, không đặc hiệu; ICD-10: J02.9.

## Tải chứng từ

1. Tải 01_hoa-don.png vào mục Hóa đơn tài chính.
2. Tải 02_bang-ke.png vào mục Bảng kê chi phí.
3. Tải 03_don-thuoc.png vào mục Đơn thuốc.

Hóa đơn và bảng kê có tổng tiền 2.500.000 VND. Web khách hàng không có trường nhập tổng tiền yêu cầu bồi thường; số tiền vẫn xuất hiện trong ảnh chứng từ để thử OCR và đối chiếu.

Thông tin hóa đơn dự kiến: mẫu số DEMO-01, ký hiệu DEMO/26E, số 00010001, ngày 15/10/2026, mã số thuế giả lập MST-DEMO-001. Đây không phải hóa đơn điện tử thật để tra cứu cơ quan thuế.

## Gợi ý kiểm thử

- Tải đầy đủ ba ảnh để kiểm tra nhận tệp, xem trước, gửi hồ sơ và hiển thị bên nhân viên.
- Bỏ một loại chứng từ để kiểm tra yêu cầu bổ sung.
- Nhập ngày khám khác với ảnh để thử chức năng phát hiện sai lệch khi backend đối chiếu được triển khai.
- Dùng lại cùng ảnh hóa đơn trong một hồ sơ khác để thử kiểm tra trùng khi backend được triển khai.

Giao diện hiện dùng dữ liệu demo; tải ảnh lên không đồng nghĩa OCR, đối chiếu SQL hay kiểm tra hóa đơn thuế đã hoạt động. Ảnh tạo bằng AI có thể sai một số ký tự; đối chiếu với ảnh trước khi dùng làm dữ liệu đánh giá độ chính xác OCR. Không sử dụng bộ ảnh này làm chuẩn đánh giá OCR chuyên nghiệp.

Tệp prompts.txt lưu bộ câu lệnh tạo ảnh; expected-data.json lưu dữ liệu đối chiếu dự kiến.
