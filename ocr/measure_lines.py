"""Measure OCR fields and cost rows against the selected realistic split."""
import argparse
import csv
from collections import Counter, defaultdict
from decimal import Decimal
from difflib import SequenceMatcher
from pathlib import Path
import re
import sys
import unicodedata

from extract_fields import fold


ROOT = Path(__file__).resolve().parents[1] / "test-data" / "realistic" / "out"
FIELDS = (
    "INVOICE_NUMBER", "SELLER_TAX_CODE", "TEMPLATE_NUMBER", "SERIES",
    "INVOICE_DATE", "TOTAL_AMOUNT", "PATIENT_NAME", "PATIENT_NAME (bỏ dấu)",
)
FIELD_COUNTS = ("present", "correct", "wrong", "review", "missing", "absent", "false_read")
LINE_COUNTS = ("expected", "correct", "missing", "extra", "wrong_money", "page_equal", "page_total")


def load_split(root, split):
    # The generator writes unquoted case IDs, paths and split names first.
    # Filter those prefixes before parsing any answers in the shared CSVs.
    with (root / "truth.csv").open(encoding="utf-8-sig", newline="") as stream:
        header = next(stream)
        pages = list(csv.DictReader(
            (line for line in stream if line.split(",", 3)[2] == split),
            fieldnames=next(csv.reader([header])),
        ))
    if not pages:
        raise ValueError(f"No documents in split {split}")
    cases = {page["case_id"] for page in pages}
    answers = defaultdict(list)
    with (root / "lines.csv").open(encoding="utf-8-sig", newline="") as stream:
        header = next(stream)
        lines = (line for line in stream if line.split(",", 1)[0] in cases)
        for row in csv.DictReader(lines, fieldnames=next(csv.reader([header]))):
            answers[row["case_id"]].append(row)
    return pages, answers


def numeric_values(row, expected=False):
    price_key = "unit_price" if expected else "unitPrice"
    return tuple(Decimal(row[key]) for key in ("quantity", price_key, "amount"))


def description_key(text):
    return " ".join(re.findall(r"\w+", fold(text)))


def match_rows(expected, actual):
    """Match each row at most once, maximizing full matches before money errors."""
    targets = [description_key(row["description"]) for row in expected]
    predictions = [description_key(row["description"]) for row in actual]
    expected_values = [numeric_values(row, expected=True) for row in expected]
    actual_values = [numeric_values(row) for row in actual]
    similarities = [
        [SequenceMatcher(None, left, right, autojunk=False).ratio() for right in predictions]
        for left in targets
    ]
    remaining_targets = set(range(len(expected)))
    remaining_predictions = set(range(len(actual)))
    counts = Counter(expected=len(expected))
    for label, equal_numbers in (("correct", True), ("wrong_money", False)):
        candidates = {
            i: sorted(
                (j for j in remaining_predictions if similarities[i][j] >= 0.84
                 and (expected_values[i] == actual_values[j]) == equal_numbers),
                key=lambda j: (-similarities[i][j], abs(i - j), j),
            )
            for i in remaining_targets
        }
        assigned = {}

        def assign(i, visited):
            for j in candidates[i]:
                if j in visited:
                    continue
                visited.add(j)
                if j not in assigned or assign(assigned[j], visited):
                    assigned[j] = i
                    return True
            return False

        for i in sorted(remaining_targets, key=lambda i: (len(candidates[i]), i)):
            assign(i, set())
        counts[label] = len(assigned)
        remaining_targets.difference_update(assigned.values())
        remaining_predictions.difference_update(assigned)
    counts.update(missing=len(remaining_targets), extra=len(remaining_predictions))
    return counts


def field_value(code, value):
    if code == "TOTAL_AMOUNT":
        return Decimal(value)
    if code == "PATIENT_NAME (bỏ dấu)":
        return " ".join(fold(value).split())
    return unicodedata.normalize("NFC", value)


def measure(root, split, process):
    pages, answers = load_split(root, split)
    fields = {code: Counter() for code in FIELDS}
    lines = Counter()
    cache = {}
    for page in pages:
        path = (root / page["file"]).resolve()
        if not path.is_relative_to(root / split):
            raise ValueError(f"Document path is outside the {split} directory")
        request = (path, page["doc_type"])
        if request not in cache:
            cache[request] = process({"path": str(path), "category": page["doc_type"]})
        result = cache[request]
        number = int(page["page"])
        if not 1 <= number <= result["pageCount"]:
            raise ValueError(f"Page {number} not in OCR output for {path.name}")
        items = [item for item in result["lineItems"] if item["page"] == number]
        lines.update(match_rows(answers[page["case_id"]], items))
        if page["TOTAL_AMOUNT"]:
            lines["page_total"] += 1
            lines["page_equal"] += sum(Decimal(item["amount"]) for item in items) == Decimal(page["TOTAL_AMOUNT"])
        actual = {field["code"]: field for field in result["fields"] if field.get("page") == number}
        for code, counts in fields.items():
            key = "PATIENT_NAME" if code.startswith("PATIENT_NAME") else code
            expected = page[key]
            field = actual.get(key, {})
            status = field.get("status", "MISSING")
            if not expected:
                counts["absent"] += 1
                counts["false_read"] += status == "READ"
                continue
            counts["present"] += 1
            if status == "READ" and field.get("value") is not None:
                correct = field_value(code, field["value"]) == field_value(code, expected)
                counts["correct" if correct else "wrong"] += 1
            else:
                counts["missing" if status == "MISSING" else "review"] += 1
    return fields, lines


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--split", choices=("dev", "test"), default="dev", help="Split to measure (default: dev)")
    args = parser.parse_args()
    from worker import process

    fields, lines = measure(ROOT, args.split, process)
    print(f"Split {args.split}")
    print("| Trường | Có trên ảnh | Đúng | Sai READ | Cần xem | Thiếu | Vắng mặt | READ khi vắng |")
    print("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |")
    for code, counts in fields.items():
        print(f"| {code} | " + " | ".join(str(counts[key]) for key in FIELD_COUNTS) + " |")
    print("\n| Dòng gốc | Đúng hoàn toàn | Thiếu | Thừa | Sai SL/đơn giá/thành tiền | Trang Σ dòng = tổng in |")
    print("| ---: | ---: | ---: | ---: | ---: | ---: |")
    print("| " + " | ".join(str(lines[key]) for key in LINE_COUNTS[:5])
          + f" | {lines['page_equal']}/{lines['page_total']} |")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
