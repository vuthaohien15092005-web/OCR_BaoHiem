"""Measure the offline OCR worker against locally verified document pages."""
import argparse
import csv
import json
import sys
import unicodedata
from collections import defaultdict
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PRIVATE = ROOT / "test-data" / "real-private"
FIELDS = (
    "INVOICE_NUMBER", "SELLER_TAX_CODE", "TEMPLATE_NUMBER", "SERIES",
    "INVOICE_DATE", "TOTAL_AMOUNT", "PATIENT_NAME",
)
COLUMNS = ("case_id", "file", "split", "doc_type", "page", *FIELDS, "field_status", "verified_by")
ACCENT_FREE_NAME = "PATIENT_NAME (bỏ dấu)"
SPLITS = ("dev", "test")
DOC_TYPES = {"INVOICE", "COST_STATEMENT", "PRESCRIPTION", "DISCHARGE_SUMMARY"}
FILE_TYPES = {".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff", ".bmp", ".heic", ".heif", ".pdf", ".xml"}
OUTCOMES = ("correct", "incorrect", "missing", "unreadable", "run_error")


def normalize(field, value, *, ignore_accents=False):
    value = str(value).strip()
    if field == "TOTAL_AMOUNT":
        amount = Decimal(value)
        if not amount.is_finite():
            raise ValueError("Non-finite amount")
        return amount
    if field == "INVOICE_DATE":
        return date.fromisoformat(value).isoformat()
    if field == "PATIENT_NAME":
        name = unicodedata.normalize("NFC", " ".join(value.split()).casefold())
        if ignore_accents:
            name = "".join(c for c in unicodedata.normalize("NFD", name)
                           if not unicodedata.category(c).startswith("M"))
            return name.replace("đ", "d")
        return name
    return value


def load_truth(private, split):
    truth = (private / "truth.csv").resolve()
    if not truth.is_relative_to(private) or truth.name != "truth.csv":
        raise ValueError("truth.csv phải nằm trong test-data/real-private/.")
    groups = defaultdict(list)
    seen = set()
    case_splits = {}
    file_splits = {}
    with truth.open(encoding="utf-8-sig", newline="") as source:
        reader = csv.DictReader(source)
        if tuple(reader.fieldnames or ()) != COLUMNS:
            raise ValueError("Cột truth.csv phải theo truth.template.csv.")
        for row in reader:
            line = reader.line_num
            try:
                if None in row or any(value is None for value in row.values()):
                    raise ValueError("Số cột không khớp.")
                if row["split"] not in SPLITS:
                    raise ValueError("split phải là dev hoặc test.")
                if split is not None and row["split"] != split:
                    continue
                case = row["case_id"].strip()
                if not case or not row["verified_by"].strip():
                    raise ValueError("Thiếu case_id hoặc verified_by.")
                if row["doc_type"] not in DOC_TYPES:
                    raise ValueError("doc_type chưa được hỗ trợ.")
                if not row["page"].strip().isascii() or not row["page"].strip().isdecimal():
                    raise ValueError("page phải là số nguyên dương.")
                page = int(row["page"])
                if page < 1:
                    raise ValueError("page phải là số nguyên dương.")
                file = Path(row["file"])
                path = (private / file).resolve()
                if file.is_absolute() or not path.is_relative_to(private) or path.suffix.lower() not in FILE_TYPES:
                    raise ValueError("file phải là đường dẫn tương đối tới chứng từ trong thư mục riêng.")
                key = (case, path, page)
                if key in seen:
                    raise ValueError("Trùng case_id, file và page.")
                seen.add(key)
                if case_splits.setdefault(case, row["split"]) != row["split"] or file_splits.setdefault(path, row["split"]) != row["split"]:
                    raise ValueError("Cùng hồ sơ hoặc tệp xuất hiện ở cả dev và test.")

                try:
                    statuses = json.loads(row["field_status"])
                except json.JSONDecodeError:
                    raise ValueError("field_status phải là JSON hợp lệ.") from None
                if not isinstance(statuses, dict) or set(statuses) != set(FIELDS):
                    raise ValueError("field_status phải có đủ bảy trường theo mẫu.")
                for field, status in statuses.items():
                    if status not in ("present", "absent", "unreadable"):
                        raise ValueError(f"Trạng thái không hợp lệ cho {field}.")
                    if bool(row[field].strip()) != (status == "present"):
                        raise ValueError(f"Giá trị của {field} chỉ được điền khi trạng thái là present.")
                    if status == "present":
                        try:
                            normalized = normalize(field, row[field])
                            if field == "INVOICE_DATE" and normalized != row[field].strip():
                                raise ValueError("Noncanonical date")
                        except (InvalidOperation, ValueError):
                            raise ValueError(f"Giá trị của {field} sai định dạng.") from None
                groups[(path, row["doc_type"])].append((line, page, row, statuses))
            except ValueError as exc:
                raise ValueError(f"truth.csv, dòng {line}. {exc}") from None
            except (OSError, RuntimeError):
                raise ValueError(f"truth.csv, dòng {line}. Không thể xác định đường dẫn chứng từ.") from None
    if not groups:
        raise ValueError("Không có dòng đáp án cho tập đã chọn.")
    return groups


def compare(field, expected, truth_status, prediction, accent_free):
    if truth_status == "unreadable":
        return "unreadable"
    value = prediction.get("value")
    if value is None or not str(value).strip():
        if truth_status == "absent":
            return "correct"
        if prediction.get("status") in ("INVALID", "UNREADABLE", "LOW_CONFIDENCE"):
            return "unreadable"
        return "missing"
    if truth_status == "absent":
        return "incorrect"
    try:
        actual = normalize(field, value, ignore_accents=accent_free)
    except (InvalidOperation, ValueError):
        return "unreadable"
    target = normalize(field, expected, ignore_accents=accent_free)
    return "correct" if target == actual else "incorrect"


def measure(groups, process):
    results = {}
    errors = []
    for (path, category), rows in groups.items():
        run_error = None
        predictions = {}
        try:
            output = process({"path": str(path), "category": category})
            page_count = output["pageCount"]
            for field in output["fields"]:
                predictions.setdefault((field["page"], field["code"]), field)
        except Exception as exc:
            run_error = type(exc).__name__

        for line, page, row, statuses in rows:
            error = run_error
            if error is None and not 1 <= page <= page_count:
                error = "PageOutOfRange"
            if error:
                errors.append({"split": row["split"], "truth_line": line, "error_type": error})
            table = results.setdefault(row["split"], {})
            for label in (*FIELDS, ACCENT_FREE_NAME):
                accent_free = label == ACCENT_FREE_NAME
                field = "PATIENT_NAME" if accent_free else label
                status = statuses[field]
                counts = table.setdefault(label, dict.fromkeys((*OUTCOMES, "numerator", "denominator"), 0))
                outcome = "run_error" if error else compare(field, row[field], status, predictions.get((page, field), {}), accent_free)
                counts[outcome] += 1
                counts["denominator"] += status != "unreadable"
                counts["numerator"] += outcome == "correct"
    return results, errors


def markdown(results):
    lines = ["# Benchmark OCR", "", "Mẫu số gồm các trường có nhãn present hoặc absent, kể cả khi OCR gặp lỗi.",
             "Trường absent được tính đúng nếu OCR không trả giá trị.", ""]
    for split in SPLITS:
        if split not in results:
            continue
        lines.extend([f"## {split}", "", "| Trường | Đúng | Sai | Thiếu | Không đọc | Lỗi chạy | Tử số / mẫu số |",
                      "| --- | ---: | ---: | ---: | ---: | ---: | ---: |"])
        for label, counts in results[split].items():
            outcomes = " | ".join(str(counts[outcome]) for outcome in OUTCOMES)
            lines.append(f"| {label} | {outcomes} | {counts['numerator']} / {counts['denominator']} |")
        lines.append("")
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--split", choices=SPLITS, help="Chỉ chạy tập đã chọn. Mặc định chạy cả hai tập.")
    args = parser.parse_args()
    private = PRIVATE.resolve()
    out = (ROOT / "out" / "benchmark").resolve()
    if not private.is_relative_to(ROOT) or not out.is_relative_to(ROOT):
        parser.error("Thư mục dữ liệu và báo cáo phải nằm trong repo.")
    try:
        groups = load_truth(private, args.split)
    except FileNotFoundError:
        parser.error("Thiếu test-data/real-private/truth.csv.")
    except (ValueError, csv.Error) as exc:
        parser.error(str(exc))

    from worker import process

    results, errors = measure(groups, process)
    timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S.%fZ")
    destination = out / timestamp
    destination.mkdir(parents=True, exist_ok=False)
    report = markdown(results)
    (destination / "report.md").write_text(report, encoding="utf-8")
    payload = {"timestamp_utc": timestamp, "splits": results, "run_errors": errors}
    (destination / "report.json").write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(report)
    print(f"Báo cáo: {destination.relative_to(ROOT).as_posix()}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
