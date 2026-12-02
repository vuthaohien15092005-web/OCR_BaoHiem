"""Generate synthetic Vietnamese medical documents and their ground truth."""

import argparse
import csv
from datetime import date, timedelta
import json
from pathlib import Path
import random

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont


OUT = Path(__file__).resolve().parent / "out"
FONTS = Path(r"C:\Windows\Fonts")
WIDTH, HEIGHT = 1650, 2200
FIELDS = (
    "INVOICE_NUMBER", "SELLER_TAX_CODE", "TEMPLATE_NUMBER", "SERIES",
    "INVOICE_DATE", "TOTAL_AMOUNT", "PATIENT_NAME",
)
LAYOUTS = ("gtgt", "vien-phi", "nha-thuoc")
TYPES = {"gtgt": "INVOICE", "vien-phi": "COST_STATEMENT", "nha-thuoc": "INVOICE"}
NAMES = (
    "Nguyễn Thị Ánh", "Trần Minh Tuấn", "Đỗ Ngọc Hạnh", "Lê Hoàng Phúc",
    "Phạm Thùy Linh", "Võ Khánh An", "Bùi Đức Thắng", "Đặng Hải Yến",
    "Hoàng Nhật Vy", "Vũ Thanh Tùng", "Hồ Bảo Ngân", "Lý Quốc Đạt",
)
SERVICES = (
    "Khám nội tổng quát", "Xét nghiệm nước tiểu", "Siêu âm ổ bụng",
    "Đo điện tim", "Chụp X-quang ngực", "Xét nghiệm đường huyết",
    "Công thức máu", "Thay băng vết thương", "Đo huyết áp",
    "Khám tai mũi họng", "Định lượng creatinin", "Đo chức năng hô hấp",
)
PRODUCTS = (
    ("Vitamin C", "viên"), ("Nước muối sinh lý", "lọ"),
    ("Bột bù điện giải", "gói"), ("Dung dịch sát khuẩn", "lọ"),
    ("Men vi sinh", "gói"), ("Viên kẽm", "viên"),
    ("Siro thảo dược", "lọ"), ("Băng gạc vô trùng", "gói"),
    ("Viên ngậm mật ong", "viên"), ("Bột chất xơ", "gói"),
    ("Dung dịch súc miệng", "lọ"), ("Viên bổ sung sắt", "viên"),
)


def make_case(rng, layout, number):
    case_id = f"{layout}-{number:03d}"
    patient = rng.choice(NAMES)
    day = date(2020, 1, 1) + timedelta(days=rng.randrange(2192))
    tax = str(rng.randrange(10**10)).zfill(10) if layout != "vien-phi" else ""
    invoice = str(rng.randrange(100000, 999999)).zfill(8) if layout != "vien-phi" else ""
    template = "1/001" if layout == "gtgt" else "01/KBCB" if layout == "vien-phi" else ""
    series = f"AA/{day:%y}E" if layout == "gtgt" else ""
    pharmacy = layout == "nha-thuoc"
    catalog = PRODUCTS if pharmacy else [(name, "") for name in SERVICES]
    items = []
    for index, (name, unit) in enumerate(rng.sample(catalog, rng.randint(3, 9)), 1):
        price = rng.randrange(642, 7801) * 10 if pharmacy else rng.randrange(32, 1251) * 1000
        quantity = rng.randint(1, 9 if pharmacy else 4)
        items.append((case_id, index, name, quantity, price, price * quantity, unit))
    total = sum(item[5] for item in items)
    rounding = pharmacy and number % 3 == 0
    payable = (total + 500) // 1000 * 1000 if rounding else total
    truth = dict(zip(FIELDS, (
        invoice, tax, template, series, day.isoformat() if layout != "vien-phi" else "",
        payable, patient,
    )))
    return case_id, truth, day, items, total, rounding


def draw_document(layout, truth, day, items, subtotal, rounding):
    gtgt, hospital, pharmacy = (layout == name for name in LAYOUTS)
    paper = Image.new("RGB", (WIDTH, HEIGHT), (253, 252, 247))
    draw = ImageDraw.Draw(paper)
    color = (26, 28, 35)
    muted = (80, 82, 89)
    border = (153, 157, 166)
    family = ("times.ttf", "timesbd.ttf") if gtgt else ("arial.ttf", "arialbd.ttf")
    fonts = {}

    def put(x, y, value, size=37, bold=False, anchor="lt", fill=color):
        key = (size, bold)
        if key not in fonts:
            fonts[key] = ImageFont.truetype(str(FONTS / family[bold]), size)
        draw.text((x, y), str(value), fill=fill, font=fonts[key], anchor=anchor)

    def center(y, value, size=37, bold=False, fill=color):
        put(WIDTH // 2, y, value, size, bold, "mt", fill)

    def rule(y, left=94, right=1556):
        draw.line((left, y, right, y), fill=border, width=2)

    def amount(value):
        return f"{value:,}" if pharmacy else f"{value:,}".replace(",", ".")

    tax, number, name = (truth[k] for k in ("SELLER_TAX_CODE", "INVOICE_NUMBER", "PATIENT_NAME"))
    if gtgt:
        put(94, 105, "BỆNH VIỆN AN TƯỜNG GIẢ LẬP", 40, True)
        put(94, 170, f"Địa chỉ: 28 đường Hoa Mây    MST: {tax}", 35)
        put(1556, 110, f"Mẫu số: {truth['TEMPLATE_NUMBER']}", 34, anchor="rt")
        put(1556, 171, f"Ký hiệu hóa đơn: {truth['SERIES']}", 34, anchor="rt")
        rule(245)
        center(300, "HÓA ĐƠN GIÁ TRỊ GIA TĂNG", 64, True)
        center(393, f"Ngày {day.day} tháng {day.month} năm {day.year}", 40)
        center(460, f"Số hóa đơn: {number}", 40, True)
        put(94, 580, f"Họ và tên người mua:       {name}", 40)
        put(94, 660, "Hình thức thanh toán: Chuyển khoản", 35)
        y = 800
    elif hospital:
        put(94, 105, "BỆNH VIỆN SAO TRÚC GIẢ LẬP", 40, True)
        put(1556, 110, f"Mẫu số: {truth['TEMPLATE_NUMBER']}", 35, anchor="rt")
        put(94, 172, "Khoa khám bệnh  •  Phòng thu viện phí", 34)
        rule(245)
        center(298, "HÓA ĐƠN VIỆN PHÍ", 64, True)
        center(390, "BẢNG KÊ CHI PHÍ KHÁM CHỮA BỆNH", 43, True)
        draw.rectangle((94, 525, 1556, 784), outline=border, width=2)
        draw.line((520, 525, 520, 784), fill=border, width=2)
        for index, (label, value) in enumerate((
            ("Họ tên", name), ("Ngày khám", day.strftime("%d/%m/%Y")),
            ("Đối tượng", "Ngoại trú"),
        )):
            y = 525 + index * 86
            if index:
                rule(y)
            put(124, y + 23, label, 38)
            put(550, y + 23, value, 38)
        y = 870
    else:
        center(105, "NHÀ THUỐC LÁ MÂY GIẢ LẬP", 57, True)
        center(188, f"Địa chỉ: 16 phố Trúc Lam    MST: {tax}", 35)
        rule(260)
        center(315, "HÓA ĐƠN THANH TOÁN", 61, True)
        put(94, 425, f"Số phiếu:       {number}", 40, True)
        put(94, 499, f"Ngày bán:       {day:%d/%m/%Y}", 38)
        put(94, 573, f"Người mua:       {name}", 40)
        y = 745

    if pharmacy:
        columns = (109, 214, 842, 1025, 1260, 1520)
        headers = ("STT", "Tên hàng", "Đơn vị", "SL", "Đơn giá", "Thành tiền")
        align = ("lt", "lt", "lt", "rt", "rt", "rt")
    else:
        columns = (109, 214, 1065, 1240, 1520)
        headers = ("STT", "Dịch vụ", "Đơn giá", "Số lượng", "Thành tiền") if hospital else (
            "STT", "Tên dịch vụ", "SL", "Đơn giá", "Thành tiền",
        )
        align = ("lt", "lt", "rt", "rt", "rt")

    draw.rectangle((94, y, 1556, y + 69), fill=(233, 235, 239), outline=border, width=2)
    for x, heading, anchor in zip(columns, headers, align):
        put(x, y + 19, heading, 31, True, anchor)
    for _, index, service, qty, price, total, unit in items:
        y += 69
        if pharmacy:
            row = (index, service, unit, qty, amount(price), amount(total))
        elif hospital:
            row = (index, service, amount(price), qty, amount(total))
        else:
            row = (index, service, qty, amount(price), amount(total))
        for x, value, anchor in zip(columns, row, align):
            put(x, y + 19, value, 35, anchor=anchor)
        rule(y + 69)
    y += 105
    if rounding:
        put(94, y, f"Cộng trước làm tròn: {amount(subtotal)}", 32)
        y += 60
    label = (
        "Tổng cộng tiền thanh toán" if gtgt else
        "Tổng cộng viện phí (không VAT)" if hospital else "Tổng cộng"
    )
    put(94, y, f"{label} :     {amount(truth['TOTAL_AMOUNT'])} VND", 46, True)
    rule(y + 74)
    put(1235, y + 102, "Người lập phiếu", 34, anchor="mt")
    center(2108, "CHỨNG TỪ MÔ PHỎNG  •  KHÔNG CÓ GIÁ TRỊ THANH TOÁN", 28, True, muted)
    return paper, min(y + 180, 2030)


def phone_photo(paper, stamp_y, rng, target):
    scale = target / HEIGHT
    angle = rng.uniform(-8, 8)
    skew = rng.uniform(.008, .036)
    shadow = rng.uniform(.06, .30)
    blur = rng.uniform(.25, .95)
    noise = rng.uniform(.6, 3)
    quality = rng.randint(55, 85)
    stamp_alpha = rng.randint(75, 140)
    stamp_x = rng.randint(1120, 1390)
    layer = Image.new("RGBA", paper.size)
    stamp = ImageDraw.Draw(layer)
    ink = (164, 25, 34, stamp_alpha)
    for radius in (89, 76):
        stamp.ellipse((stamp_x - radius, stamp_y - radius, stamp_x + radius, stamp_y + radius),
                      outline=ink, width=5)
    stamp.text((stamp_x, stamp_y), "MÔ PHỎNG", ink,
               font=ImageFont.truetype(str(FONTS / "arialbd.ttf"), 24), anchor="mm")
    paper.paste(layer, mask=layer.getchannel("A"))

    w, h = round(WIDTH * scale), target
    image = cv2.resize(np.asarray(paper), (w, h), interpolation=cv2.INTER_AREA)
    margin = round(h * .105)
    size = (w + 2 * margin, h + 2 * margin)
    src = np.float32([[0, 0], [w - 1, 0], [w - 1, h - 1], [0, h - 1]])
    dst = src + margin + np.float32([
        [rng.uniform(-1, 1) * skew * h, rng.uniform(-1, 1) * skew * h] for _ in src
    ])
    rotation = cv2.getRotationMatrix2D((size[0] / 2, size[1] / 2), angle, 1)
    dst = cv2.transform(dst[None, :, :], rotation)[0]
    transform = cv2.getPerspectiveTransform(src, dst)
    photo = cv2.warpPerspective(image, transform, size)
    mask = cv2.warpPerspective(np.full((h, w), 255, np.uint8), transform, size)

    x = np.linspace(0, 1, size[0], dtype=np.float32)[None, :]
    y = np.linspace(0, 1, size[1], dtype=np.float32)[:, None]
    grain = np.cos(75 * x + 6 * np.sin(3 * y)) + np.sin(243 * x + 9 * y)
    desk = np.array((111, 87, 72), np.float32) + grain[:, :, None] * 5
    drop = cv2.GaussianBlur(np.roll(mask, (10, 9), axis=(0, 1)), (0, 0), 8)
    desk *= 1 - drop[:, :, None].astype(np.float32) * (.34 / 255)
    photo = photo.astype(np.float32) + desk * (1 - mask[:, :, None] / 255)
    if rng.choice((False, True)):
        x = 1 - x
    light = 1 - shadow * np.clip(.55 * x + .45 * y + .26 * np.exp(-((x - .18) / .18) ** 2), 0, 1)
    photo *= light[:, :, None]
    photo = cv2.GaussianBlur(photo, (0, 0), blur)
    sensor = np.random.default_rng(rng.getrandbits(64))
    photo += sensor.normal(0, noise, photo.shape[:2]).astype(np.float32)[:, :, None]
    notes = (
        f"paper_px={target}; rotation_deg={angle:.2f}; perspective_max={skew:.3f}; "
        f"light_falloff={shadow:.2f}; blur_sigma={blur:.2f}; noise_sigma={noise:.2f}; "
        f"jpeg_quality={quality}; stamp_alpha={stamp_alpha}"
    )
    return Image.fromarray(np.clip(photo, 0, 255).astype(np.uint8)), quality, notes


def generate(n, seed):
    rng = random.Random(seed)
    plan = [(LAYOUTS[index % 3], index // 3 + 1) for index in range(n)]
    # Pair within each layout when possible, then balance the remaining cases.
    groups = [[entry for entry in plan if entry[0] == layout] for layout in LAYOUTS]
    halves, leftovers = set(), []
    for group in groups:
        rng.shuffle(group)
        halves.update(group[:len(group) // 2])
        if len(group) % 2:
            leftovers.append(group[len(group) // 2])
    rng.shuffle(leftovers)
    halves.update(leftovers[:n // 2 - len(halves)])

    for split in ("dev", "test"):
        (OUT / split).mkdir(parents=True, exist_ok=True)
    truth_rows, line_rows = [], []
    for layout, number in plan:
        split = "dev" if (layout, number) in halves else "test"
        case_id, truth, day, items, total, rounding = make_case(rng, layout, number)
        paper, stamp_y = draw_document(layout, truth, day, items, total, rounding)
        target = rng.randint(780, 1250) if number % 3 else rng.randint(1350, 2200)
        photo, quality, notes = phone_photo(paper, stamp_y, rng, target)
        file = f"{split}/{case_id}.jpg"
        photo.save(OUT / file, quality=quality)
        statuses = {key: "present" if value != "" else "absent" for key, value in truth.items()}
        truth_rows.append({
            "case_id": case_id, "file": file, "split": split, "doc_type": TYPES[layout], "page": 1,
            **truth, "field_status": json.dumps(statuses), "verified_by": "generator",
            "notes": f"layout={layout}; {notes}; rounded_to_1000={int(rounding)}",
        })
        line_rows.extend(item[:6] for item in items)

    with (OUT / "truth.csv").open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(
            stream, ("case_id", "file", "split", "doc_type", "page", *FIELDS,
                     "field_status", "verified_by", "notes"),
        )
        writer.writeheader()
        writer.writerows(truth_rows)
    with (OUT / "lines.csv").open("w", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream)
        writer.writerow(("case_id", "line_no", "description", "quantity", "unit_price", "amount"))
        writer.writerows(line_rows)
    print(f"Generated {n} synthetic cases (dev={len(halves)}, test={n - len(halves)}) with seed={seed}")
    print(f"Output: {OUT}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--n", type=int, default=36)
    parser.add_argument("--seed", type=int, default=7)
    args = parser.parse_args()
    if args.n < 2:
        parser.error("--n must be at least 2")
    generate(args.n, args.seed)
