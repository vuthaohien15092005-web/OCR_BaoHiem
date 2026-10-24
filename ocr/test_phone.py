"""Image stress tests use synthetic documents only; not a real-phone accuracy benchmark."""
from pathlib import Path
import json,time,sys
import cv2,numpy as np
from PIL import Image,ImageFilter
import pillow_heif
from worker import process
from extract_fields import parse

ROOT=Path(__file__).resolve().parent.parent
OUT=ROOT/"test-results/ocr-phone";OUT.mkdir(parents=True,exist_ok=True)
source=Image.open(ROOT/"test-data/chung-tu-ngoai-tru/01_hoa-don.png").convert("RGB")
source.save(OUT/"invoice-clean.png")
source.rotate(90,expand=True).save(OUT/"invoice-sideways.jpg",quality=88)
source.rotate(180,expand=True).save(OUT/"invoice-upside-down.jpg",quality=88)
rotated=source.rotate(90,expand=True);exif=rotated.getexif();exif[274]=6
rotated.save(OUT/"invoice-exif.jpg",quality=88,exif=exif)
source.save(OUT/"invoice-iphone.heic",format="HEIF",quality=85)
array=np.array(source);h,w=array.shape[:2]
dst=np.float32([[220,140],[1450,280],[1320,2070],[110,1880]])
matrix=cv2.getPerspectiveTransform(np.float32([[0,0],[w-1,0],[w-1,h-1],[0,h-1]]),dst)
paper=cv2.warpPerspective(array,matrix,(1600,2200),borderValue=(70,65,60))
gradient=np.linspace(.46,.92,1600,dtype=np.float32)[None,:,None]
noisy=np.clip(paper.astype(np.float32)*gradient+np.random.default_rng(7).normal(0,2,paper.shape),0,255).astype(np.uint8)
Image.fromarray(noisy).save(OUT/"invoice-perspective-lowlight.jpg",quality=68)
Image.new("RGB",(1100,1600),"white").save(OUT/"blank.jpg")
source.filter(ImageFilter.GaussianBlur(18)).save(OUT/"unreadable-blur.jpg",quality=50)
# Scanned and digitally generated PDFs exercise both extraction paths.
source.save(OUT/"invoice-scanned.pdf",resolution=200)
from reportlab.pdfgen.canvas import Canvas
c=Canvas(str(OUT/"invoice-text.pdf"));c.drawString(50,790,"HOA DON TAI CHINH")
for y,t in enumerate(["Ho va ten: Nguyen Van An","Ngay hoa don: 15/10/2026","So hoa don: 00010001","Tong thanh toan: 2.500.000 VND","Mau so: DEMO-01","Ky hieu: DEMO/26E","Ma so thue: MST-DEMO-001","DOCUMENT SIMULATION FOR AUTOMATED OCR TEST ONLY"]):c.drawString(50,750-y*25,t)
c.save()
(OUT/"invoice.xml").write_text('<?xml version="1.0" encoding="UTF-8"?><HDon><TTChung><SHDon>00010001</SHDon><MSHDon>DEMO-01</MSHDon><KHHDon>DEMO/26E</KHHDon><NLap>2026-10-15</NLap></TTChung><NBan><Ten>CO SO MO PHONG</Ten><MST>MST-DEMO-001</MST></NBan><TToan><TgTTTBSo>2500000</TgTTTBSo></TToan></HDon>',encoding="utf-8")
report=[];failures=[]
for name in ["invoice-clean.png","invoice-sideways.jpg","invoice-upside-down.jpg","invoice-exif.jpg","invoice-iphone.heic","invoice-perspective-lowlight.jpg","invoice-scanned.pdf","invoice-text.pdf","invoice.xml","blank.jpg","unreadable-blur.jpg"]:
 start=time.time();result=process({"path":str(OUT/name),"category":"INVOICE"})
 fields={f["code"]:f["value"] for f in result["fields"] if f["value"] is not None}
 row={"file":name,"seconds":round(time.time()-start,2),"engine":result["engine"],"confidence":result["confidence"],"warnings":result["warnings"],"fields":fields}
 (OUT/(name+".json")).write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding="utf-8")
 if name in ["blank.jpg","unreadable-blur.jpg"]:
  ok=bool(set(result["warnings"])&{"TOO_LITTLE_TEXT","POSSIBLE_BLUR","LOW_OCR_CONFIDENCE"})
 else:
  ok=fields.get("INVOICE_NUMBER")=="00010001" and fields.get("INVOICE_DATE")=="2026-10-15" and fields.get("TOTAL_AMOUNT") in ("2500000","2500000.00")
  if name not in ["invoice-text.pdf","invoice.xml"]:ok=ok and fields.get("PATIENT_NAME")=="Nguyễn Văn An"
 row["passed"]=ok;report.append(row)
 if not ok:failures.append(name)
 print(json.dumps(row,ensure_ascii=False),flush=True)
# Regression: imaging service must not replace medical diagnosis.
assert parse([{"text":"Chẩn đoán hình ảnh 1 900.000","confidence":99},{"text":"Chẩn đoán: Viêm họng cấp","confidence":90}],"INVOICE",False)[0]["value"]=="Viêm họng cấp"
(OUT/"report.json").write_text(json.dumps({"cases":report,"failures":failures},ensure_ascii=False,indent=2),encoding="utf-8")
print("PASS" if not failures else "FAIL",str(len(report))+" OCR input/quality cases; failures="+str(failures))
sys.exit(1 if failures else 0)
