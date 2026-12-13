"""Local AI pass (VietOCR, CNN + Transformer) that restores Vietnamese diacritics.

Tesseract finds the text lines and reads them first. VietOCR then re-reads the
letter-bearing segments of those lines from the same pixels. A VietOCR token is
accepted only when, after removing diacritics and case, it is identical to the
Tesseract token. The AI can therefore change "hong" into "họng" or "MO PHONG"
into "MÔ PHỎNG", but it can never change a digit, an amount, a date or a letter.

Runs fully offline. Weights are read from ocr/models/vietocr/<model>.pth
(downloaded once with `python ocr/setup_ai.py`). Disable with OCR_AI=0.
"""
import os, re, time, unicodedata
from pathlib import Path

MODEL_NAME = os.environ.get("OCR_AI_MODEL", "vgg_seq2seq")
WEIGHTS = Path(os.environ.get("OCR_AI_WEIGHTS", Path(__file__).resolve().parent / "models" / "vietocr" / f"{MODEL_NAME}.pth"))
_predictor = None
_status = None


def fold(s):
    return "".join(c for c in unicodedata.normalize("NFD", s.replace("Đ", "D").replace("đ", "d")) if unicodedata.category(c) != "Mn").lower()


def status():
    """Return availability without loading torch when the pass is disabled."""
    if os.environ.get("OCR_AI", "1") == "0":
        return {"enabled": False, "reason": "OCR_AI=0"}
    if not WEIGHTS.exists():
        return {"enabled": False, "reason": f"missing weights {WEIGHTS.name}; run python ocr/setup_ai.py"}
    try:
        import vietocr, torch  # noqa: F401
    except ImportError as exc:
        return {"enabled": False, "reason": f"missing package: {exc.name}"}
    return {"enabled": True, "model": MODEL_NAME, "weights": WEIGHTS.name}


def predictor():
    global _predictor, _status
    if _status is None:
        _status = status()
    if not _status["enabled"]:
        return None
    if _predictor is None:
        import torch
        # Mỗi tiến trình OCR thường trú nạp một mô hình; giới hạn luồng để nhiều tiến trình không tranh CPU.
        torch.set_num_threads(max(1, int(os.environ.get("OCR_TORCH_THREADS", "2"))))
        from vietocr.tool.config import Cfg
        from vietocr.tool.predictor import Predictor
        config = Cfg.load_config_from_name(MODEL_NAME)
        config["device"] = "cpu"
        config["weights"] = str(WEIGHTS)
        config["cnn"]["pretrained"] = False  # never download the backbone; weights already contain it
        _predictor = Predictor(config)
    return _predictor


def _same_band(word, line):
    cx = (word["box"][0] + word["box"][2]) / 2
    cy = (word["box"][1] + word["box"][3]) / 2
    x0, y0, x1, y1 = line["box"]
    return x0 - 2 <= cx <= x1 + 2 and y0 - 2 <= cy <= y1 + 2


def _segments(result):
    """Split each OCR line into horizontally separated word groups (table cells)."""
    out = []
    words = [w for w in result.get("words", []) if w.get("box")]
    for index, line in enumerate(result.get("lines", [])):
        if not line.get("box"):
            continue
        members = sorted((w for w in words if _same_band(w, line)), key=lambda w: w["box"][0])
        if not members:
            continue
        height = max(8, line["box"][3] - line["box"][1])
        group = [members[0]]
        for word in members[1:]:
            if word["box"][0] - group[-1]["box"][2] > 1.2 * height:
                out.append((index, group)); group = [word]
            else:
                group.append(word)
        out.append((index, group))
    keep = []
    for index, group in out:
        # Row numbers and "|" cell borders are not text; reading them only confuses the model.
        while group and not any(c.isalpha() for c in group[0]["text"]):
            group = group[1:]
        while group and not any(c.isalpha() for c in group[-1]["text"]):
            group = group[:-1]
        if not group:
            continue
        text = " ".join(w["text"] for w in group)
        letters = sum(c.isalpha() for c in text)
        if letters >= 2 and letters >= .4 * len(text.replace(" ", "")):
            keep.append((index, group))
    return keep


def _crop(gray, group):
    from PIL import Image
    x0 = min(w["box"][0] for w in group); y0 = min(w["box"][1] for w in group)
    x1 = max(w["box"][2] for w in group); y1 = max(w["box"][3] for w in group)
    pad = max(3, (y1 - y0) // 4)
    h, w = gray.shape[:2]
    return Image.fromarray(gray[max(0, y0 - pad):min(h, y1 + pad), max(0, x0 - pad):min(w, x1 + pad)]).convert("RGB")


def _strip(token):
    return re.sub(r"^[^\w]+|[^\w]+$", "", token)


def _marks(ch):
    marks = set(unicodedata.normalize("NFD", ch)[1:])
    if ch in "đĐ":
        marks.add("stroke")
    return marks


def choose_char(tess, viet):
    """Pick one character. The AI may only ADD diacritic information:
    "o"→"ọ", "Ơ"→"Ở", "é"→"ệ" are accepted; "Ẫ"→"Â" (drops a mark) and "ẩ"→"ầ" (swaps
    at equal detail) keep Tesseract's reading. Case always follows Tesseract."""
    if not tess.isalpha():
        return tess
    t, v = _marks(tess), _marks(viet)
    picked = viet if (t < v or len(v) > len(t)) else tess
    return picked.upper() if tess.isupper() else picked.lower()


def _apply_case(source, target):
    """Merge one token character by character (same base letters guaranteed by caller)."""
    src = unicodedata.normalize("NFC", source)
    tgt = unicodedata.normalize("NFC", target)
    if len(src) != len(tgt):
        return src
    return "".join(choose_char(a, b) for a, b in zip(src, tgt))


def merge_tokens(tess_tokens, viet_text):
    """Return corrected tokens, or None when the readings do not align safely."""
    fixed = _merge_by_tokens(tess_tokens, viet_text)
    return fixed if fixed is not None else _merge_by_letters(tess_tokens, viet_text)


def _merge_by_letters(tess_tokens, viet_text):
    """Fallback when spacing differs ("Xétnghiệm" vs "Xét nghiệm") or a stray "|" was read.

    Only letters and digits are compared. Their folded sequences must be identical,
    so the AI still cannot add, drop or change a base character.
    """
    viet_chars = [c for c in unicodedata.normalize("NFC", viet_text) if c.isalnum()]
    tess_chars = [c for c in "".join(tess_tokens) if c.isalnum()]
    if not tess_chars or len(viet_chars) != len(tess_chars):
        return None
    if any(fold(a) != fold(b) for a, b in zip(tess_chars, viet_chars)):
        return None
    source = iter(viet_chars)
    fixed = []
    for token in tess_tokens:
        out = []
        for ch in unicodedata.normalize("NFC", token):
            if ch.isalnum():
                out.append(choose_char(ch, next(source)))
            else:
                out.append(ch)
        fixed.append("".join(out))
    return fixed


def _merge_by_tokens(tess_tokens, viet_text):
    viet_tokens = [t for t in viet_text.split() if _strip(t)]
    tess_core = [_strip(t) for t in tess_tokens]
    if len(viet_tokens) != len([t for t in tess_core if t]):
        return None
    viet_iter = iter(_strip(t) for t in viet_tokens)
    fixed = []
    for raw, core in zip(tess_tokens, tess_core):
        if not core:
            fixed.append(raw); continue
        candidate = next(viet_iter)
        if fold(candidate) != fold(core):
            return None
        new_core = _apply_case(core, candidate)
        fixed.append(raw.replace(core, new_core, 1))
    return fixed


def restore_diacritics(gray, *results, budget_seconds=6.0):
    """Correct the given Tesseract results in place. Returns a report for the API/UI."""
    report = {"engine": "VietOCR/" + MODEL_NAME, "segments": 0, "changedWords": 0, "changes": [], "seconds": 0.0}
    model = predictor()
    if model is None:
        report.update(_status or status()); report["engine"] = None
        return report
    start = time.time()
    jobs, cache = [], {}
    for result in results:
        for index, group in _segments(result):
            key = tuple(round(v / 6) for v in (min(w["box"][0] for w in group), min(w["box"][1] for w in group),
                                                max(w["box"][2] for w in group), max(w["box"][3] for w in group)))
            jobs.append((result, index, group, key))
            cache.setdefault(key, None)
    keys = list(cache)
    crops = []
    for key in keys:
        group = next(g for _, _, g, k in jobs if k == key)
        crops.append(_crop(gray, group))
    predictions = []
    for i in range(0, len(crops), 16):
        if time.time() - start > budget_seconds:
            break
        predictions.extend(model.predict_batch(crops[i:i + 16]))
    for key, text in zip(keys, predictions):
        cache[key] = text
    report["segments"] = len(predictions)
    for result, index, group, key in jobs:
        viet = cache.get(key)
        if not viet:
            continue
        tokens = [w["text"] for w in group]
        fixed = merge_tokens(tokens, viet)
        if not fixed:
            continue
        line = result["lines"][index]
        text, cursor = line["text"], 0
        for word, old, new in zip(group, tokens, fixed):
            if old == new:
                continue
            pos = text.find(old, cursor)
            if pos < 0:
                continue
            text = text[:pos] + new + text[pos + len(old):]
            cursor = pos + len(new)
            word["text"] = new
            report["changedWords"] += 1
            if len(report["changes"]) < 40 and {"from": old, "to": new} not in report["changes"]:
                report["changes"].append({"from": old, "to": new})
        if text != line["text"]:
            result["text"] = result["text"].replace(line["text"], text, 1)
            line["text"] = text
            line["aiCorrected"] = True
    report["seconds"] = round(time.time() - start, 2)
    return report
