"""Safety tests for the VietOCR diacritic pass. No model needed: tests the merge rule only."""
import ai_reader as a

CASES = [
    (["Viêm", "hong", "cấp,"], "Viêm họng cấp,", ["Viêm", "họng", "cấp,"]),
    (["CO", "SO", "Y", "TE", "MO", "PHONG"], "Cơ sở y tế mô phỏng", ["CƠ", "SỞ", "Y", "TẾ", "MÔ", "PHỎNG"]),
    (["Xét", "nghiém"], "Xét nghiệm", ["Xét", "nghiệm"]),
    (["|", "Xétnghiệm"], "Xét nghiệm", ["|", "Xétnghiệm"]),          # spacing differs: letters fallback
    (["Thuốc", "theo", "don"], "Thuốc theo đơn", ["Thuốc", "theo", "đơn"]),
    (["Tổng:", "700.000"], "Tổng: 700.000", ["Tổng:", "700.000"]),
    (["SƠ"], "SỞ", ["SỞ"]),                     # partial mark completed
    (["MẪU"], "MÂU", ["MẪU"]),                  # AI would drop a mark: keep Tesseract
    (["Chẩn"], "Chần", ["Chẩn"]),               # AI would swap a mark: keep Tesseract
    (["Đơn"], "Don", ["Đơn"]),                  # AI never removes đ
]
REJECT = [
    (["700.000"], "780.000"),                 # a digit would change
    (["Nguyễn", "Văn", "An"], "Nguyễn Văn Anh"),  # a letter would be added
    (["THUỐC", "MẪU", "B"], "THUỐC MẪU BO"),
    (["hong"], "long"),                        # a base letter would change
]

ok = 0
for tokens, viet, expected in CASES:
    got = a.merge_tokens(tokens, viet)
    assert got == expected, (tokens, viet, got)
    ok += 1
for tokens, viet in REJECT:
    assert a.merge_tokens(tokens, viet) is None, (tokens, viet)
    ok += 1
print(f"ai_reader merge tests: {ok}/{len(CASES) + len(REJECT)} PASS")
