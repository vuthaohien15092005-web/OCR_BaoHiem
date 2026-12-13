"""Kiểm thử đọc và đối chiếu mã QR hóa đơn điện tử (không cần mô hình AI)."""
import sys
from pathlib import Path
import numpy as np
from PIL import Image
sys.path.insert(0, str(Path(__file__).resolve().parent))
import qr_reader as q

ok = total = 0
def check(cond, name):
    global ok, total
    total += 1; ok += bool(cond)
    print(("PASS " if cond else "FAIL ") + name)

pipe = q.parse("MST=0101234567|KHMSHDon=1|KHHDon=C26TAA|SHDon=00000123|NLap=15/10/2026|TgTTTBSo=2.500.000")
check(pipe.get("SELLER_TAX_CODE", {}).get("value") == "0101234567" and pipe["TOTAL_AMOUNT"]["value"] == "2500000", "dạng khóa=giá trị, số tiền có dấu chấm")
check(pipe["INVOICE_DATE"]["value"] == "2026-10-15", "ngày dd/mm/yyyy chuẩn hóa về ISO")
url = q.parse("https://hoadon.example.vn/tra-cuu?mst=0101234567&shdon=00000123&khhdon=C26TAA")
check(url.get("INVOICE_NUMBER", {}).get("value") == "00000123" and "SERIES" in url, "dạng URL tra cứu")
js = q.parse('{"Mã số thuế":"0101234567","Số hóa đơn":"00000123","Tổng tiền":"990000"}')
check(js.get("TOTAL_AMOUNT", {}).get("value") == "990000" and js["SELLER_TAX_CODE"]["value"] == "0101234567", "dạng JSON, nhãn tiếng Việt có dấu")
tlv = q.parse("0110010123456704080000012306071500000")
check(tlv.get("SELLER_TAX_CODE", {}).get("value") == "0101234567" and tlv.get("TOTAL_AMOUNT", {}).get("value") == "1500000", "dạng ID–độ dài–giá trị")
check(q.parse("0101234567|1|C26TAA|123") == {}, "chuỗi không nhãn: không đoán")
check(q.parse("MST=ABC") == {}, "mã số thuế sai định dạng bị bỏ")

def fields():
    return [{"code": "TOTAL_AMOUNT", "value": "2500000", "status": "READ", "box": [1, 2, 3, 4]},
            {"code": "INVOICE_NUMBER", "value": None, "status": "MISSING", "box": None}]
f = fields(); r = q.reconcile(f, ["TgTTTBSo=2500000|SHDon=00010001"], 1)
check(r["matched"] == ["TOTAL_AMOUNT"] and f[0].get("qrVerified"), "trùng QR -> xác nhận trường OCR")
check(r["filled"] == ["INVOICE_NUMBER"] and f[1]["value"] == "00010001" and f[1]["recognitionSource"] == "QR", "OCR thiếu -> điền từ QR")
f = fields(); r = q.reconcile(f, ["TgTTTBSo=2100000"], 1)
check(r["mismatchCount"] == 1 and f[0]["value"] == "2500000" and f[0]["qrValue"] == "2100000", "tổng tiền in khác QR -> giữ số in, ghi số QR để API thuế phân xử")
f = [{"code": "INVOICE_NUMBER", "value": "00010007", "status": "READ", "box": None}]; r = q.reconcile(f, ["SHDon=00010001"], 1)
check(f[0]["value"] == "00010001" and f[0]["printedValue"] == "00010007" and r["mismatched"][0]["kept"] == "QR", "số hóa đơn OCR khác QR -> dùng QR để tra cứu thuế đúng hóa đơn")
r = q.reconcile(fields(), ["https://hd.hmuh.vn/tra-cuu?ma=AB12"], 1)
check(r["kind"] == "LOOKUP_LINK" and r["links"][0]["domain"] == "hd.hmuh.vn" and not r["recognized"], "QR chỉ là link tra cứu -> ghi tên miền")
check(q.reconcile(fields(), ["hd.hmuh.vn"], 1)["links"][0]["domain"] == "hd.hmuh.vn", "link không có https:// vẫn nhận ra tên miền")
f = fields(); r = q.reconcile(f, ["hello world"], 1)
check(r["found"] and not r["recognized"] and f == fields(), "QR không phải hóa đơn -> không đổi gì")

data = Path(__file__).resolve().parent.parent / "test-data" / "qr"
if (data / "hoa-don-qr-khop.png").exists():
    for name, code, want in [("hoa-don-qr-khop.png", "SERIES", "DEMO/26E"), ("hoa-don-qr-dien-thoai.jpg", "INVOICE_NUMBER", "00010001"), ("hoa-don-qr-lech-tong-tien.png", "INVOICE_NUMBER", "00010006")]:
        payloads = q.decode(np.array(Image.open(data / name).convert("RGB")))
        got = {k: v["value"] for p in payloads for k, v in q.parse(p).items()}
        check(got.get(code) == want, f"giải mã ảnh {name}")
    check(q.decode(np.array(Image.open(data.parent / "chung-tu-ngoai-tru" / "01_hoa-don.png").convert("RGB"))) == [], "ảnh không có QR -> rỗng")
print(f"PASS: {ok}/{total} kiểm thử mã QR hóa đơn")
sys.exit(0 if ok == total else 1)
