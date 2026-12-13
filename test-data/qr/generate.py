"""Tạo ảnh hóa đơn mẫu có mã QR (dữ liệu mô phỏng) để kiểm thử đối chiếu QR–OCR.

python test-data/qr/generate.py
"""
from pathlib import Path
import json
import cv2
import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
SRC = HERE.parent / "chung-tu-ngoai-tru" / "01_hoa-don.png"
BASE = {"MST": "MST-DEMO-001", "KHMSHDon": "DEMO-01", "KHHDon": "DEMO/26E", "SHDon": "00010001",
        "NLap": "2026-10-15", "TgTTTBSo": "2500000", "MCCQT": "TRA-CUU-DEMO-00010001"}


def qr_image(text, size):
    encoder = cv2.QRCodeEncoder.create() if hasattr(cv2.QRCodeEncoder, "create") else cv2.QRCodeEncoder()
    code = encoder.encode(text)
    code = cv2.resize(code, (size, size), interpolation=cv2.INTER_NEAREST)
    return cv2.cvtColor(code, cv2.COLOR_GRAY2RGB)


def stamp(payload, size=165, at=(855, 1200)):
    page = np.array(Image.open(SRC).convert("RGB"))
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
    # Chữ in ghi 2.500.000 nhưng mã QR (dữ liệu gốc) ghi 2.100.000: chữ in đã bị sửa.
    "hoa-don-qr-lech-tong-tien.png": json.dumps({**BASE, "TgTTTBSo": "2100000"}),
}
truth = {}
for name, payload in cases.items():
    page = stamp(payload)
    if name.endswith(".jpg"):
        Image.fromarray(phone(page)).save(HERE / name, quality=80)
    else:
        Image.fromarray(page).save(HERE / name)
    truth[name] = payload
(HERE / "expected.json").write_text(json.dumps(truth, ensure_ascii=False, indent=1), encoding="utf-8")
print("Đã tạo", ", ".join(cases))
