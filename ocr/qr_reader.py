"""Đọc mã QR trên bản thể hiện hóa đơn điện tử và đối chiếu với kết quả OCR.

Mã QR là dữ liệu máy đọc, không phụ thuộc chất lượng chữ in: khi đọc được, nó dùng để
(1) điền trường OCR còn thiếu, (2) xác nhận trường OCR đã đọc, (3) phát hiện chỗ chữ in khác mã
(OCR đọc sai hoặc chứng từ bị sửa) để nhân viên xem lại ảnh gốc.

Nội dung QR khác nhau theo nhà cung cấp hóa đơn. Bộ phân tích nhận các dạng có nhãn:
JSON, URL tra cứu có tham số, "khóa=giá trị"/"khóa:giá trị" ngăn bởi | ; & hoặc xuống dòng,
và chuỗi ID–độ dài–giá trị (cấu trúc QĐ 1450/QĐ-TCT; bảng ID dưới đây là bảng của dự án, cấu hình được).
Không có nhãn thì không đoán: chuỗi lạ được ghi lại nhưng không dùng để đối chiếu.
"""
import json, re, unicodedata, urllib.parse
from decimal import Decimal, InvalidOperation
import cv2
import numpy as np
from extract_fields import normalize

KEYS = {
    "mst": "SELLER_TAX_CODE", "masothue": "SELLER_TAX_CODE", "mstnban": "SELLER_TAX_CODE", "nbmst": "SELLER_TAX_CODE", "taxcode": "SELLER_TAX_CODE", "sellertaxcode": "SELLER_TAX_CODE",
    "khmshdon": "TEMPLATE_NUMBER", "mauso": "TEMPLATE_NUMBER", "mshdon": "TEMPLATE_NUMBER", "template": "TEMPLATE_NUMBER", "templatecode": "TEMPLATE_NUMBER",
    "khhdon": "SERIES", "kyhieu": "SERIES", "series": "SERIES", "invoiceseries": "SERIES",
    "shdon": "INVOICE_NUMBER", "sohoadon": "INVOICE_NUMBER", "sohd": "INVOICE_NUMBER", "invoiceno": "INVOICE_NUMBER", "invoicenumber": "INVOICE_NUMBER",
    "nlap": "INVOICE_DATE", "ngaylap": "INVOICE_DATE", "ngayhoadon": "INVOICE_DATE", "invoicedate": "INVOICE_DATE",
    "tgtttbso": "TOTAL_AMOUNT", "tongtien": "TOTAL_AMOUNT", "tgtien": "TOTAL_AMOUNT", "tongthanhtoan": "TOTAL_AMOUNT", "total": "TOTAL_AMOUNT", "totalamount": "TOTAL_AMOUNT",
    "mccqt": "LOOKUP_CODE", "matracuu": "LOOKUP_CODE", "mtc": "LOOKUP_CODE", "lookupcode": "LOOKUP_CODE",
}
# Bảng ID cho dạng ID(2 số)–độ dài(2 số)–giá trị. Cấu hình theo nhà cung cấp hóa đơn thực tế.
TLV_IDS = {"01": "SELLER_TAX_CODE", "02": "TEMPLATE_NUMBER", "03": "SERIES", "04": "INVOICE_NUMBER", "05": "INVOICE_DATE", "06": "TOTAL_AMOUNT", "07": "LOOKUP_CODE"}
LABELS = {"SELLER_TAX_CODE": "Mã số thuế", "TEMPLATE_NUMBER": "Mẫu số", "SERIES": "Ký hiệu", "INVOICE_NUMBER": "Số hóa đơn",
          "INVOICE_DATE": "Ngày hóa đơn", "TOTAL_AMOUNT": "Tổng tiền", "LOOKUP_CODE": "Mã tra cứu"}


def _key(text):
    text = "".join(c for c in unicodedata.normalize("NFD", text.replace("Đ", "D").replace("đ", "d")) if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]", "", text.lower())


def _tlv(payload):
    out, i = {}, 0
    while i + 4 <= len(payload):
        tag, size = payload[i:i + 2], payload[i + 2:i + 4]
        if not (tag.isdigit() and size.isdigit()) or i + 4 + int(size) > len(payload):
            return {}
        out[tag] = payload[i + 4:i + 4 + int(size)]
        i += 4 + int(size)
    return out if i == len(payload) and out else {}


def parse(payload):
    """Chuỗi QR -> {mã trường: giá trị đã chuẩn hóa}. Chỉ nhận trường có nhãn rõ ràng."""
    payload = (payload or "").strip()
    pairs = []
    try:
        data = json.loads(payload)
        if isinstance(data, dict):
            pairs = [(k, str(v)) for k, v in data.items()]
    except ValueError:
        pass
    if not pairs and re.match(r"https?://", payload, re.I):
        pairs = [(k, v[0]) for k, v in urllib.parse.parse_qs(urllib.parse.urlparse(payload).query).items() if v]
    if not pairs:
        tlv = _tlv(payload)
        if tlv:
            pairs = [(TLV_IDS[t], v) for t, v in tlv.items() if t in TLV_IDS]
    if not pairs:
        for part in re.split(r"[|;&\n]+", payload):
            m = re.match(r"\s*([^=:]{2,30}?)\s*[=:]\s*(.+?)\s*$", part)
            if m:
                pairs.append((m[1], m[2]))
    fields = {}
    for key, raw in pairs:
        code = key if key in LABELS else KEYS.get(_key(key))
        if not code or code in fields:
            continue
        value = normalize(code, raw)
        if value is not None:
            fields[code] = {"raw": raw, "value": value}
    return fields


def decode(image):
    """Tìm và giải mã mọi mã QR trong ảnh (RGB hoặc xám). Thử vài tỷ lệ và bản nhị phân hóa."""
    gray = image if image.ndim == 2 else cv2.cvtColor(image, cv2.COLOR_RGB2GRAY)
    detector = cv2.QRCodeDetector()
    edge = max(gray.shape)
    scales = [s for s in (1.0, 1600 / edge, 2400 / edge, 0.5) if 0.2 < s <= 3]
    for scale in dict.fromkeys(round(s, 3) for s in scales):
        img = gray if scale == 1 else cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC)
        for candidate in (img, cv2.threshold(img, 0, 255, cv2.THRESH_BINARY | cv2.THRESH_OTSU)[1]):
            try:
                ok, texts, _, _ = detector.detectAndDecodeMulti(candidate)
            except cv2.error:
                ok, texts = False, []
            found = [t for t in (texts if ok else []) if t]
            if not found:
                try:
                    text, _, _ = detector.detectAndDecode(candidate)
                except cv2.error:
                    text = ""
                found = [text] if text else []
            if found:
                return list(dict.fromkeys(found))
    return []


def _same(code, a, b):
    if code == "TOTAL_AMOUNT":
        try:
            return Decimal(str(a)) == Decimal(str(b))
        except InvalidOperation:
            return False
    return str(a).strip().upper() == str(b).strip().upper()


def reconcile(fields, payloads, page):
    """Đối chiếu trường OCR với QR, sửa `fields` tại chỗ và trả về báo cáo.

    - OCR thiếu/không hợp lệ -> điền từ QR (recognitionSource = "QR").
    - OCR trùng QR -> đánh dấu qrVerified.
    - OCR khác QR ở khóa tra cứu (mã số thuế, mẫu số, ký hiệu, số, ngày, mã tra cứu) -> dùng giá trị QR
      để tra cứu API thuế đúng hóa đơn (OCR hay đọc sai một ký tự).
    - OCR khác QR ở tổng tiền -> GIỮ số in và ghi số trong QR: API thuế (nguồn gốc) sẽ phân xử;
      chênh lệch là dấu hiệu chữ in bị sửa hoặc OCR đọc sai, nhân viên xem ảnh gốc.
    - QR chỉ là đường link (trang tra cứu của bệnh viện/nhà cung cấp) -> ghi tên miền, không đổi trường nào.
    """
    report = {"found": bool(payloads), "payloads": [p[:300] for p in payloads], "fields": {}, "matched": [], "filled": [], "mismatched": []}
    qr = {}
    for payload in payloads:
        for code, item in parse(payload).items():
            qr.setdefault(code, item)
    report["fields"] = {code: item["value"] for code, item in qr.items()}
    report["recognized"] = bool(qr)
    report["links"] = []
    for payload in payloads:
        url = payload.strip()
        if not re.match(r"https?://", url, re.I) and re.match(r"[\w.-]+\.[a-z]{2,}(/|$)", url, re.I):
            url = "https://" + url
        host = urllib.parse.urlparse(url).hostname if re.match(r"https?://", url, re.I) else None
        if host:
            report["links"].append({"domain": host.lower(), "url": url[:300]})
    report["kind"] = "INVOICE_DATA" if qr else "LOOKUP_LINK" if report["links"] else "OTHER" if payloads else "NONE"
    for code, item in qr.items():
        existing = [f for f in fields if f["code"] == code]
        ocr = next((f for f in existing if f.get("value") is not None and f.get("status") != "INVALID"), None)
        qr_field = {"code": code, "raw": item["raw"], "value": item["value"], "confidence": None, "page": page, "box": None, "status": "READ", "recognitionSource": "QR"}
        if ocr is None:
            if existing:
                fields[fields.index(existing[0])] = qr_field
            else:
                fields.append(qr_field)
            report["filled"].append(code)
        elif _same(code, ocr["value"], item["value"]):
            ocr["qrVerified"] = True
            report["matched"].append(code)
        elif code == "TOTAL_AMOUNT":
            report["mismatched"].append({"code": code, "label": LABELS[code], "printed": ocr["value"], "qr": item["value"], "kept": "PRINTED"})
            ocr["qrValue"] = item["value"]
        else:
            report["mismatched"].append({"code": code, "label": LABELS[code], "printed": ocr["value"], "qr": item["value"], "kept": "QR"})
            fields[fields.index(ocr)] = {**qr_field, "printedValue": ocr["value"], "box": ocr.get("box")}
    report["mismatchCount"] = len(report["mismatched"])
    return report
