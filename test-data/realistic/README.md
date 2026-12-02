# Bộ ảnh chứng từ mô phỏng

Bộ ảnh dùng dữ liệu sinh tự động và tên cơ sở hư cấu. Ba bố cục gồm hóa đơn GTGT bệnh viện, hóa đơn viện phí theo mẫu 01/KBCB và hóa đơn nhà thuốc. Mỗi chứng từ có 3–9 dòng. Một số hóa đơn nhà thuốc ghi tổng thanh toán làm tròn đến 1.000 VND.

Chạy từ thư mục gốc dự án trên Windows với các thư viện OCR đã cài và bộ font Times New Roman, Arial trong `C:\Windows\Fonts`.

```powershell
.venv\Scripts\python.exe test-data/realistic/generate.py --n 36 --seed 7
```

Mặc định có 36 ca, 12 ca mỗi bố cục và 18 ca mỗi split. Seed cố định dữ liệu, cách chia và biến đổi ảnh. Bản in được vẽ ở 1.650 × 2.200 px rồi giảm độ phân giải theo từng ca, đặt trên nền bàn, biến đổi phối cảnh, xoay, thêm dấu đỏ, bóng, nhiễu, mờ và nén JPEG.

- `out/dev/` và `out/test/` chứa JPEG. Dùng danh sách trong `truth.csv` để chọn ca của lần sinh hiện tại.
- `out/truth.csv` chứa đáp án theo trường. Cột `file` là đường dẫn tương đối từ `out/`. `field_status` là JSON với giá trị `present` hoặc `absent` theo nội dung chứng từ. Cột `notes` bổ sung bố cục, mức biến đổi và cờ làm tròn.
- `out/lines.csv` chứa các dòng chi phí gốc, liên kết bằng `case_id`. Tổng các dòng là tổng trước khi làm tròn.

Chỉ dùng split `dev` để đo trong quá trình phát triển. Đếm `READ` khớp đáp án là đúng, `READ` khác đáp án là sai và các trạng thái còn lại là cần xem. So tên có dấu sau chuẩn hóa Unicode NFC, so số tiền theo giá trị số và giữ nguyên số 0 đầu của định danh. Đếm riêng trường vắng mặt mà OCR vẫn trả `READ`.

```powershell
@'
import csv
from collections import Counter
from decimal import Decimal
from pathlib import Path
import sys
from unicodedata import normalize

sys.path.insert(0, "ocr")
from worker import process

root = Path("test-data/realistic/out").resolve()
scores = {}
with (root / "truth.csv").open(encoding="utf-8", newline="") as stream:
    for row in csv.DictReader(stream):
        if row["split"] != "dev":
            continue
        assert Path(row["file"]).parts[0] == "dev"
        result = process({"path": str(root / row["file"]), "category": row["doc_type"]})
        fields = {field["code"]: field for field in result["fields"]}
        for code in ("INVOICE_NUMBER", "SELLER_TAX_CODE", "TEMPLATE_NUMBER", "SERIES",
                     "INVOICE_DATE", "TOTAL_AMOUNT", "PATIENT_NAME"):
            count = scores.setdefault(code, Counter())
            field = fields.get(code, {})
            expected = row[code]
            if not expected:
                count["absent"] += 1
                count["false_read"] += field.get("status") == "READ"
            elif field.get("status") != "READ":
                count["review"] += 1
            else:
                convert = Decimal if code == "TOTAL_AMOUNT" else lambda s: normalize("NFC", s)
                count["correct" if convert(field["value"]) == convert(expected) else "wrong"] += 1
for code, count in scores.items():
    print(code, dict(count))
'@ | .venv\Scripts\python.exe -
```
