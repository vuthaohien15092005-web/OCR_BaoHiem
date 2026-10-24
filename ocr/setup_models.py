"""Download pinned, public language models only. Never uploads document data."""
from pathlib import Path
import hashlib, json, urllib.request

ROOT=Path(__file__).resolve().parent/"models"
SOURCES={
 "best/vie.traineddata":("tessdata_best","e12c65a915945e4c28e237a9b52bc4a8f39a0cec","vie"),
 "best/eng.traineddata":("tessdata_best","e12c65a915945e4c28e237a9b52bc4a8f39a0cec","eng"),
 "fast/vie.traineddata":("tessdata_fast","87416418657359cb625c412a48b6e1d6d41c29bd","vie"),
 "fast/eng.traineddata":("tessdata_fast","87416418657359cb625c412a48b6e1d6d41c29bd","eng"),
 "fast/osd.traineddata":("tessdata_fast","87416418657359cb625c412a48b6e1d6d41c29bd","osd"),
}
manifest={}
for name,(repo,commit,language) in SOURCES.items():
 target=ROOT/name;target.parent.mkdir(parents=True,exist_ok=True)
 url=f"https://raw.githubusercontent.com/tesseract-ocr/{repo}/{commit}/{language}.traineddata"
 if not target.exists():
  request=urllib.request.Request(url,headers={"User-Agent":"ClaimDesk-OCR-Setup"})
  with urllib.request.urlopen(request,timeout=90) as response:
   data=response.read()
  if len(data)<10000:raise RuntimeError("Invalid language model download")
  temporary=target.with_suffix(".download");temporary.write_bytes(data);temporary.replace(target)
 manifest[name]={"url":url,"sha256":hashlib.sha256(target.read_bytes()).hexdigest(),"bytes":target.stat().st_size}
 print("Ready:",name)
(ROOT/"manifest.json").write_text(json.dumps(manifest,indent=2),encoding="utf-8")
