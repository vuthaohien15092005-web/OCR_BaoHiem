"""Tạo ảnh hóa đơn mẫu có mã QR (dữ liệu mô phỏng) để kiểm thử đối chiếu QR–OCR.

python test-data/qr/generate.py
"""
from pathlib import Path
import json
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
SRC = HERE.parent / "chung-tu-ngoai-tru" / "01_hoa-don.png"
BASE = {"MST": "MST-DEMO-001", "KHMSHDon": "DEMO-01", "KHHDon": "DEMO/26E", "SHDon": "00010001",
        "NLap": "2026-10-15", "TgTTTBSo": "2500000", "MCCQT": "TRA-CUU-DEMO-00010001"}


def qr_image(text, size):
    encoder = cv2.QRCodeEncoder.create() if hasattr(cv2.QRCodeEncoder, "create") else cv2.QRCodeEncoder()
    code = encoder.encode(text)
    code = cv2.resize(code, (size, size), interpolation=cv2.INTER_NEAREST)
    return cv2.cvtColor(code, cv2.COLOR_GRAY2RGB)


FONTS = [r"C:\Windows\Fonts\arial.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"]
# Vị trí chữ trên ảnh gốc 01_hoa-don.png (đo bằng Tesseract): số hóa đơn và mã tra cứu.
NUMBER_BOX, LOOKUP_BOX = (211, 458, 324, 478), (205, 1283, 513, 1303)


def retype(page, box, text):
    """Thay một dòng chữ in (giả lập hóa đơn khác số) bằng chữ mới cùng cỡ."""
    img = Image.fromarray(page)
    draw = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    draw.rectangle((x0 - 3, y0 - 4, x1 + 40, y1 + 4), fill=(255, 255, 255))
    font = next((ImageFont.truetype(f, 23) for f in FONTS if Path(f).exists()), ImageFont.load_default())
    draw.text((x0, y0 - 3), text, fill=(30, 30, 30), font=font)
    return np.array(img)


def stamp(payload, size=165, at=(855, 1200), number=None):
    page = np.array(Image.open(SRC).convert("RGB"))
    if number:
        page = retype(page, NUMBER_BOX, number)
        page = retype(page, LOOKUP_BOX, "TRA-CUU-DEMO-" + number)
    x, y = at
    page[y:y + size, x:x + size] = qr_image(payload, size)
    return page


def phone(page):
    h, w = page.shape[:2]
    dst = np.float32([[w * .1, h * .05], [w * .94, h * .1], [w * .9, h * .96], [w * .05, h * .88]])
    m = cv2.getPerspectiveTransform(np.float32([[0, 0], [w - 1, 0], [w - 1, h - 1], [0, h - 1]]), dst)
    warped = cv2.warpPerspective(page, m, (w, h), borderValue=(70, 65, 60))
    shade = np.linspace(.55, .95, w, dtype=np.float32)[None, :, None]
    return np.clip(warped.astype(np.float32) * shade, 0, 255).astype(np.uint8)


cases = {
    "hoa-don-qr-khop.png": "|".join(f"{k}={v}" for k, v in BASE.items()),
    "hoa-don-qr-dien-thoai.jpg": "https://hoadon.example.vn/tra-cuu?" + "&".join(f"{k}={v}" for k, v in BASE.items()),
    # Hóa đơn số 00010006: dữ liệu gốc (mã QR, API thuế mô phỏng) ghi 2.100.000 nhưng chữ in là 2.500.000.
    "hoa-don-qr-lech-tong-tien.png": json.dumps({**BASE, "SHDon": "00010006", "MCCQT": "TRA-CUU-DEMO-00010006", "TgTTTBSo": "2100000"}),
}
NUMBERS = {"hoa-don-qr-lech-tong-tien.png": "00010006"}
truth = {}
for name, payload in cases.items():
    page = stamp(payload, number=NUMBERS.get(name))
    if name.endswith(".jpg"):
        Image.fromarray(phone(page)).save(HERE / name, quality=80)
    else:
        Image.fromarray(page).save(HERE / name)
    truth[name] = payload
(HERE / "expected.json").write_text(json.dumps(truth, ensure_ascii=False, indent=1), encoding="utf-8")
print("Đã tạo", ", ".join(cases))
