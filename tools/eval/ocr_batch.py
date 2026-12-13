"""Run the group's OCR worker on 3 synthetic documents under 4 image conditions."""
import json, sys, time
from pathlib import Path
import cv2, numpy as np
from PIL import Image, ImageFilter
REPO = Path(sys.argv[1]); OUT = Path(sys.argv[2]); OUT.mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(REPO / "ocr"))
from worker import process
DOCS = {"INVOICE": "01_hoa-don.png", "COST_STATEMENT": "02_bang-ke.png", "PRESCRIPTION": "03_don-thuoc.png"}
def variants(src):
    yield "scan", src, ".png"
    r = src.rotate(90, expand=True); ex = r.getexif(); ex[274] = 6
    yield "phone_rotated", (r, ex), ".jpg"
    a = np.array(src); h, w = a.shape[:2]
    dst = np.float32([[w*.12, h*.06], [w*.95, h*.12], [w*.88, h*.95], [w*.06, h*.86]])
    m = cv2.getPerspectiveTransform(np.float32([[0,0],[w-1,0],[w-1,h-1],[0,h-1]]), dst)
    p = cv2.warpPerspective(a, m, (w, h), borderValue=(70,65,60))
    g = np.linspace(.46, .92, w, dtype=np.float32)[None,:,None]
    n = np.clip(p.astype(np.float32)*g + np.random.default_rng(7).normal(0,2,p.shape), 0, 255).astype(np.uint8)
    yield "phone_perspective_lowlight", Image.fromarray(n), ".jpg"
    yield "blur_unreadable", src.filter(ImageFilter.GaussianBlur(18)), ".jpg"
results = {}
for cat, fn in DOCS.items():
    src = Image.open(REPO/"test-data/chung-tu-ngoai-tru"/fn).convert("RGB")
    for cond, img, ext in variants(src):
        path = OUT/f"{cat}_{cond}{ext}"
        if isinstance(img, tuple): img[0].save(path, quality=88, exif=img[1])
        elif ext == ".jpg": img.save(path, quality=68 if "lowlight" in cond else 50)
        else: img.save(path)
        t = time.time(); r = process({"path": str(path), "category": cat}); sec = round(time.time()-t, 2)
        results[f"{cat}|{cond}"] = {"seconds": sec, "confidence": r["confidence"], "warnings": r["warnings"], "text": r["text"],
            "lineItems": r.get("lineItems"), "fields": [{"code": f["code"], "value": f["value"], "status": f.get("status"), "alternatives": f.get("alternatives")} for f in r["fields"]]}
        print(cat, cond, sec, {f["code"]: f["value"] for f in r["fields"] if f["value"]}, flush=True)
(OUT/"ocr_results.json").write_text(json.dumps(results, ensure_ascii=False, indent=1), encoding="utf-8")
