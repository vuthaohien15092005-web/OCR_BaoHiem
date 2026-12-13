"""Offline document OCR. Input/output JSON over stdio; no network access."""
import os
os.environ.setdefault("OMP_THREAD_LIMIT","2")
import sys,json,math,re,base64,io,warnings
from decimal import Decimal
from pathlib import Path
import numpy as np
import cv2
from PIL import Image,ImageOps,UnidentifiedImageError
import pillow_heif
import tesserocr
from tesserocr import PSM,OEM,RIL
import ai_reader
import qr_reader
from extract_fields import check_invoice_lookup,check_total,fold,line_items,normalize,parse,recover_series,table_rows,VERSION

pillow_heif.register_heif_opener()
Image.MAX_IMAGE_PIXELS=45_000_000
warnings.simplefilter("error",Image.DecompressionBombWarning)
MODELS=Path(__file__).resolve().parent/"models"
PROJECT=MODELS.parent.parent
# Tesseract's native Windows fopen does not accept UTF-8 absolute paths.
# An ASCII relative model path from the project cwd also works in Vietnamese folders.
os.chdir(PROJECT)
ENGINE="claimdesk-phone-ocr-1.2"
_APIS={}
_OSD_API=None

def _get_api(fast,lang):
 key=(bool(fast),lang)
 api=_APIS.get(key)
 if api is None:
  api=tesserocr.PyTessBaseAPI(path="ocr/models/"+("fast" if fast else "best"),lang=lang,oem=OEM.LSTM_ONLY)
  _APIS[key]=api
 return api

def _get_osd():
 global _OSD_API
 if _OSD_API is None:
  _OSD_API=tesserocr.PyTessBaseAPI(path="ocr/models/fast",lang="osd",psm=PSM.OSD_ONLY)
 return _OSD_API

def open_image(path):
 with Image.open(path) as source:
  if getattr(source,"n_frames",1)>1 and source.format not in {"HEIF","HEIC"}:raise ValueError("Ảnh nhiều khung chưa được hỗ trợ. Vui lòng gửi từng trang.")
  image=ImageOps.exif_transpose(source)
  if "A" in image.getbands():
   bg=Image.new("RGB",image.size,"white");bg.paste(image,mask=image.getchannel("A"));image=bg
  else:image=image.convert("RGB")
  image.load()
  if image.width<100 or image.height<100:raise ValueError("Ảnh quá nhỏ. Hãy gửi ảnh gốc rõ nét.")
  return image.copy()

def recognize(image,fast=False,psm=PSM.AUTO,page=1,lang="vie+eng"):
 api=_get_api(fast,lang)
 api.SetPageSegMode(psm)
 api.SetVariable("preserve_interword_spaces","1")
 try:
  api.SetImage(Image.fromarray(image))
  api.Recognize()
  text=api.GetUTF8Text() or ""
  if not text.strip():return {"text":"","confidence":0,"words":[],"lines":[]}
  iterator=api.GetIterator();words=[];lines=[]
  if iterator:
   for word in tesserocr.iterate_level(iterator,RIL.WORD):
    try:value=(word.GetUTF8Text(RIL.WORD) or "").strip()
    except RuntimeError:continue
    if word.IsAtBeginningOf(RIL.TEXTLINE):
     line=(word.GetUTF8Text(RIL.TEXTLINE) or "").strip()
     if line:lines.append({"text":line,"confidence":round(word.Confidence(RIL.TEXTLINE),2),"box":list(word.BoundingBox(RIL.TEXTLINE)),"page":page})
    if value:words.append({"text":value,"confidence":round(word.Confidence(RIL.WORD),2),"box":list(word.BoundingBox(RIL.WORD)),"page":page})
  confidence=round(sum(w["confidence"]*len(w["text"]) for w in words)/max(1,sum(len(w["text"]) for w in words)),2)
  return {"text":text,"confidence":confidence,"words":words,"lines":lines}
 finally:
  api.Clear()

def score(result):
 text=fold(result["text"])
 labels=sum(k in text for k in ["hoa don","benh nhan","ho va ten","ngay","tong","chan doan","bang ke","don thuoc","ma so thue","so hoa don"])
 letters=sum(c.isalpha() for c in text)
 return result["confidence"]+min(letters,700)/70+labels*2

def orientation(gray):
 small=cv2.resize(gray,None,fx=min(1,1100/max(gray.shape)),fy=min(1,1100/max(gray.shape)),interpolation=cv2.INTER_AREA)
 try:
  api=_get_osd()
  api.SetPageSegMode(PSM.OSD_ONLY)
  try:
   api.SetImage(Image.fromarray(small));osd=api.DetectOrientationScript()
   if osd and osd.get("orient_conf",0)>=5:return int(osd["orient_deg"]),round(osd["orient_conf"],2)
  finally:
   api.Clear()
 except Exception:pass
 # Limited fallback for upside-down/sideways photos; choose text evidence, never claim values.
 candidates=[]
 probe=cv2.resize(gray,None,fx=min(1,1100/max(gray.shape)),fy=min(1,1100/max(gray.shape)),interpolation=cv2.INTER_AREA)
 for degrees in (0,90,180,270):
  rotated=np.ascontiguousarray(np.rot90(probe,degrees//90))
  result=recognize(rotated,fast=True,psm=PSM.SPARSE_TEXT)
  candidates.append((score(result),degrees))
 return max(candidates)[1],None

def perspective(rgb):
 h,w=rgb.shape[:2];scale=min(1,1200/max(h,w))
 small=cv2.resize(rgb,None,fx=scale,fy=scale,interpolation=cv2.INTER_AREA)
 gray=cv2.cvtColor(small,cv2.COLOR_RGB2GRAY)
 edges=cv2.Canny(cv2.GaussianBlur(gray,(5,5),0),35,110)
 edges=cv2.morphologyEx(edges,cv2.MORPH_CLOSE,np.ones((5,5),np.uint8))
 contours,_=cv2.findContours(edges,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
 for contour in sorted(contours,key=cv2.contourArea,reverse=True)[:12]:
  area=cv2.contourArea(contour)/(small.shape[0]*small.shape[1])
  if not .5<area<.98:continue
  polygon=cv2.approxPolyDP(contour,.02*cv2.arcLength(contour,True),True)
  if len(polygon)!=4 or not cv2.isContourConvex(polygon):continue
  # A large table border on white paper is not the paper edge.
  mask=np.zeros(gray.shape,np.uint8);cv2.fillPoly(mask,[polygon],255)
  inner=cv2.subtract(mask,cv2.erode(mask,np.ones((15,15),np.uint8)))
  outer=cv2.subtract(cv2.dilate(mask,np.ones((15,15),np.uint8)),mask)
  if not np.any(outer) or cv2.mean(gray,mask=inner)[0]-cv2.mean(gray,mask=outer)[0]<12:continue
  points=polygon.reshape(4,2).astype(np.float32)/scale
  sums=points.sum(axis=1);diff=np.diff(points,axis=1).ravel()
  ordered=np.array([points[np.argmin(sums)],points[np.argmin(diff)],points[np.argmax(sums)],points[np.argmax(diff)]],np.float32)
  if len(np.unique(ordered,axis=0))<4:continue
  tl,tr,br,bl=ordered
  width=int(max(np.linalg.norm(br-bl),np.linalg.norm(tr-tl)))
  height=int(max(np.linalg.norm(tr-br),np.linalg.norm(tl-bl)))
  if min(width,height)<400 or max(width,height)>6000:continue
  target=np.array([[0,0],[width-1,0],[width-1,height-1],[0,height-1]],np.float32)
  return cv2.warpPerspective(rgb,cv2.getPerspectiveTransform(ordered,target),(width,height),borderValue=(255,255,255)),True
 return rgb,False

def deskew(gray):
 scale=min(1,1400/max(gray.shape));small=cv2.resize(gray,None,fx=scale,fy=scale)
 edges=cv2.Canny(small,50,150)
 lines=cv2.HoughLinesP(edges,1,np.pi/180,threshold=80,minLineLength=int(small.shape[1]*.25),maxLineGap=15)
 angles=[]
 if lines is not None:
  for x1,y1,x2,y2 in np.asarray(lines).reshape(-1,4):
   angle=math.degrees(math.atan2(y2-y1,x2-x1))
   if abs(angle)<12:angles.append(angle)
 angle=float(np.median(angles)) if len(angles)>=2 else 0
 if abs(angle)<.25:return gray,0
 h,w=gray.shape
 matrix=cv2.getRotationMatrix2D((w/2,h/2),angle,1)
 # Expanded canvas keeps page corners during deskew.
 cos,sin=abs(matrix[0,0]),abs(matrix[0,1]);nw=int(h*sin+w*cos);nh=int(h*cos+w*sin)
 matrix[0,2]+=nw/2-w/2;matrix[1,2]+=nh/2-h/2
 return cv2.warpAffine(gray,matrix,(nw,nh),flags=cv2.INTER_CUBIC,borderValue=255),round(angle,2)

def small_text_scale(gray):
 # Estimate glyph height from dark connected components. Ignore speckles,
 # rules, and paper edges. A page with little text still gets a size check.
 edge=max(gray.shape)
 _,ink=cv2.threshold(gray,0,255,cv2.THRESH_BINARY_INV|cv2.THRESH_OTSU)
 _,_,stats,_=cv2.connectedComponentsWithStats(ink,connectivity=8)
 _,_,width,height,area=stats[1:].T
 glyphs=(height>=6)&(height<=75)&(width>=2)&(width<=1.6*height)&(area>=.15*width*height)&(area>=12)
 glyph_height=float(np.median(height[glyphs])) if np.count_nonzero(glyphs)>=24 else None
 if edge>=1200 and (glyph_height is None or glyph_height>=18):return 1
 text_scale=math.ceil(28/glyph_height) if glyph_height else 1
 return min(4,max(2,text_scale,math.ceil(2000/edge)))

def retry_cost_table(image,sources,total,page,remove_vertical=False,ai_pass=None):
 if not total.get("box"):return []
 bottom=total["box"][1]
 headers=[]
 for source in sources:
  for line in table_rows(source):
   text=fold(line["text"])
   if re.search(r"\b(?:stt|ten\s*(?:dich\s*vu|hang)|dich\s*vu|noi\s*dung)\b",text) and re.search(r"\b(?:sl|don|thanh|luong)\b",text):
    if line["box"][3]<bottom:headers.append(line["box"])
 if not headers:return []
 header=max(headers,key=lambda box:box[1])
 top=max(0,header[1]-10)
 if bottom-top<2*(header[3]-header[1]):return []
 cropped=image[top:bottom].copy()
 # Long horizontal and vertical table rules can make AUTO and SINGLE_BLOCK omit or split rows.
 ink=cv2.threshold(cropped,0,255,cv2.THRESH_BINARY_INV|cv2.THRESH_OTSU)[1]
 if remove_vertical:
  thick=cv2.dilate(ink,np.ones((3,3),np.uint8))
  h_rules=cv2.morphologyEx(thick,cv2.MORPH_OPEN,np.ones((1,max(50,cropped.shape[1]//5)),np.uint8))
  v_rules=cv2.morphologyEx(thick,cv2.MORPH_OPEN,np.ones((max(50,cropped.shape[0]//3),1),np.uint8))
  rules=cv2.dilate(cv2.bitwise_or(h_rules,v_rules),np.ones((3,3),np.uint8))
 else:
  rules=cv2.morphologyEx(ink,cv2.MORPH_OPEN,np.ones((1,max(50,cropped.shape[1]//5)),np.uint8))
 cropped[rules>0]=255
 result=recognize(cropped,page=page,psm=PSM.SINGLE_BLOCK)
 if ai_pass is not None:
  extra=ai_reader.restore_diacritics(cropped,result)
  ai_pass["changedWords"]=ai_pass.get("changedWords",0)+extra.get("changedWords",0)
  ai_pass["seconds"]=round(ai_pass.get("seconds",0)+extra.get("seconds",0),2)
  for change in extra.get("changes",[]):
   if change not in ai_pass.setdefault("changes",[]):ai_pass["changes"].append(change)
 for line in result["lines"]:
  line["box"][1]+=top
  line["box"][3]+=top
 return result["lines"]

def verify_line_field(gray,category,code,box,page):
 if not box:return None
 x1,y1,x2,y2=box;pad=14;h,w=gray.shape[:2]
 ox,oy=max(0,x1-pad),max(0,y1-pad)
 crop=gray[oy:min(h,y2+pad),ox:min(w,max(x2+pad,int(w*.96)))]
 if crop.size==0 or min(crop.shape[:2])<12:return None
 result=recognize(crop,page=page,psm=PSM.SINGLE_LINE,lang="vie+eng")
 for line in result["lines"]:
  line["box"]=[ox+line["box"][0],oy+line["box"][1],ox+line["box"][2],oy+line["box"][3]]
 parsed=parse(result["lines"],category,False,items=())
 return next((f for f in parsed if f["code"]==code and f["status"]=="READ" and f["value"] is not None),None)

def photo_page(image,page,category):
 rgb=np.array(image);original=[image.width,image.height];notes=[]
 source_rgb=rgb
 if min(original)<700:notes.append("LOW_RESOLUTION")
 if max(original)>3600:
  factor=3600/max(original);rgb=cv2.resize(rgb,None,fx=factor,fy=factor,interpolation=cv2.INTER_AREA)
 rgb,cropped=perspective(rgb)
 gray=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY)
 rotation,orient_conf=orientation(gray)
 gray=np.ascontiguousarray(np.rot90(gray,(rotation//90)%4))
 gray,angle=deskew(gray)
 small_scale=small_text_scale(gray)
 scale=small_scale if small_scale>1 else min(3,max(1,2400/max(gray.shape)))
 if scale>1:gray=cv2.resize(gray,None,fx=scale,fy=scale,interpolation=cv2.INTER_CUBIC)
 blur=float(cv2.Laplacian(gray,cv2.CV_64F).var())
 if blur<45:notes.append("POSSIBLE_BLUR")
 if small_scale>1:
  gray=cv2.addWeighted(gray,1.22,cv2.GaussianBlur(gray,(0,0),1),-.22,0)
 background=cv2.GaussianBlur(gray,(0,0),25)
 normalized=cv2.divide(gray,np.maximum(background,1),scale=255)
 normalized=cv2.addWeighted(normalized,1.25,cv2.GaussianBlur(normalized,(0,0),1),-.25,0)
 variants=[("illumination-normalized",normalized,PSM.AUTO)]
 first=recognize(normalized,page=page);first["variant"]=variants[0][0]
 candidates=[first]
 count=sum(f["value"] is not None for f in parse(first["lines"],category,False,items=()))
 if first["confidence"]<88 or count<3:
  enhanced=cv2.createCLAHE(clipLimit=2,tileGridSize=(8,8)).apply(gray)
  second=recognize(enhanced,page=page);second["variant"]="clahe";candidates.append(second)
 if max(c["confidence"] for c in candidates)<80 or max(len(c["words"]) for c in candidates)<20:
  binary=cv2.adaptiveThreshold(normalized,255,cv2.ADAPTIVE_THRESH_GAUSSIAN_C,cv2.THRESH_BINARY,41,13)
  third=recognize(binary,page=page,psm=PSM.SPARSE_TEXT);third["variant"]="adaptive-sparse";candidates.append(third)
 best=max(candidates,key=score)
 # Human-language fields use a dedicated Vietnamese pass on the grayscale
 # image, preserving fine accent strokes that illumination sharpening can erase.
 # Numeric/Latin invoice identifiers continue to use the bilingual pass.
 # This pass receives only pixels: no contract, declaration, or name dictionary.
 vietnamese=recognize(gray,page=page,lang="vie",psm=PSM.SINGLE_BLOCK)
 # Local AI (VietOCR) re-reads letter segments and restores diacritics only;
 # digits and base letters stay exactly as Tesseract read them.
 ai_pass=ai_reader.restore_diacritics(gray,*candidates,vietnamese)
 if len(best["words"])<5:notes.append("TOO_LITTLE_TEXT")
 if best["confidence"]<75:notes.append("LOW_OCR_CONFIDENCE")
 fields=parse(best["lines"],category,items=())
 # Disagreement between alternate preprocessing attempts requires human review.
 parsed_candidates=[parse(c["lines"],category,False,items=()) for c in candidates]
 for field in fields:
  alternatives={x["value"] for parsed in parsed_candidates for x in parsed if x["code"]==field["code"] and x["value"] is not None}
  if field["value"] is not None and len(alternatives)>1:
   field["alternatives"]=sorted(alternatives);field["status"]="LOW_CONFIDENCE"
 viet_fields=parse(vietnamese["lines"],category,False,items=())
 series=next((field for field in fields if field["code"]=="SERIES"),None)
 viet_series=next((field for field in viet_fields if field["code"]=="SERIES"),None)
 if series and viet_series:
  recovered=recover_series(series,viet_series)
  if recovered:fields[fields.index(series)]={**recovered,"recognitionSource":"vie/grayscale"}
 human_codes={"PATIENT_NAME"}
 diagnostics=[]
 for candidate in viet_fields:
  if candidate["code"] not in human_codes:continue
  previous=next((f for f in fields if f["code"]==candidate["code"]),None)
  if previous and previous["value"] and previous["value"]!=candidate["value"]:
   diagnostics.append({"code":candidate["code"],"bilingualValue":previous["value"],"vietnameseValue":candidate["value"],"selectedSource":"vie/grayscale"})
  candidate["recognitionSource"]="vie/grayscale"
  if previous:fields[fields.index(previous)]=candidate
  else:fields.append(candidate)
 check_invoice_lookup(fields)
 # The single-block pass can recover valid fields split by the automatic
 # layout. When passes disagree on an identifier, re-verify the raw grayscale line.
 fallback_codes={"INVOICE_DATE","TOTAL_AMOUNT","SELLER_TAX_CODE","PRESCRIPTION_DATE","MEDICAL_DATE",
                 "ADMISSION_DATE","DISCHARGE_DATE","ICD10_CODE","DIAGNOSIS_TEXT","SELLER_NAME",
                 "TEMPLATE_NUMBER","INVOICE_NUMBER","LOOKUP_CODE","IDENTITY_NUMBER","POLICY_NUMBER","MEMBER_NUMBER"}
 verify_codes={"INVOICE_NUMBER","TEMPLATE_NUMBER","SELLER_TAX_CODE","LOOKUP_CODE","ICD10_CODE",
               "IDENTITY_NUMBER","POLICY_NUMBER","MEMBER_NUMBER"}
 for candidate in viet_fields:
  code=candidate["code"]
  if code not in fallback_codes or candidate["status"]!="READ":continue
  previous=next((f for f in fields if f["code"]==code),None)
  if previous and previous["value"] is not None:
   if code in verify_codes and previous["status"]=="READ" and previous["value"]!=candidate["value"]:
    verified=verify_line_field(gray,category,code,previous.get("box") or candidate.get("box"),page)
    if verified and verified["value"]==candidate["value"]:
     diagnostics.append({"code":code,"bilingualValue":previous["value"],"vietnameseValue":candidate["value"],"selectedSource":"vie+eng/grayscale-line"})
     verified["recognitionSource"]="vie+eng/grayscale-line"
     fields[fields.index(previous)]=verified
    elif not (verified and verified["value"]==previous["value"]):
     alts=sorted({previous["value"],candidate["value"],*([verified["value"]] if verified and verified.get("value") else [])})
     previous["alternatives"]=alts;previous["status"]="LOW_CONFIDENCE"
   continue
  candidate["recognitionSource"]="vie/grayscale"
  if previous:fields[fields.index(previous)]=candidate
  else:fields.append(candidate)
 # E-invoice QR: machine-readable data checks (and if needed replaces) the printed fields.
 qr=None
 if category=="INVOICE":
  payloads=qr_reader.decode(source_rgb)
  qr=qr_reader.reconcile(fields,payloads,page) if payloads else {"found":False}
  if qr.get("mismatchCount"):notes.append("QR_MISMATCH")
 # Leo: số hóa đơn lệch hậu tố mã tra cứu -> chưa chắc. Bỏ qua khi số hóa đơn đã lấy/xác thực từ mã QR.
 if not any(f["code"]=="INVOICE_NUMBER" and (f.get("recognitionSource")=="QR" or f.get("qrVerified")) for f in fields):
  check_invoice_lookup(fields)
 # Complement rows from passes on the same image using their coordinates.
 total=next((f for f in fields if f["code"]=="TOTAL_AMOUNT" and f["value"] is not None),None)
 alternates=[candidate["lines"] for candidate in [*candidates,vietnamese] if candidate is not best]
 target=total["value"] if total and total["status"]=="READ" else None
 items=line_items(best["lines"],alternates,total=target)
 if target and (not items or abs(sum(Decimal(item["amount"]) for item in items)-Decimal(target))>1000):
  retry=retry_cost_table(normalized,[best["lines"],*alternates],total,page,ai_pass=ai_pass)
  if retry:
   alternates=[*alternates,retry]
   items=line_items(best["lines"],alternates,total=target)
  if not items or abs(sum(Decimal(item["amount"]) for item in items)-Decimal(target))>1000:
   grid_retry=retry_cost_table(gray,[best["lines"],*alternates],total,page,remove_vertical=True,ai_pass=ai_pass)
   if grid_retry:items=line_items(best["lines"],[*alternates,grid_retry],total=target)
 if total:
  check_total(total,items)
  if total.get("reason")=="LINE_ITEMS_TOTAL_MISMATCH":notes.append("LINE_ITEMS_TOTAL_MISMATCH")
 return {**best,"fields":fields,"lineItems":items,"warnings":notes,"engine":"TESSERACT","page":page,
  "aiPass":ai_pass,"qr":qr,
  "vietnamesePass":{"text":vietnamese["text"],"lines":vietnamese["lines"],"selectionDifferences":diagnostics},
  "preprocessing":{"exifTranspose":True,"perspectiveCorrected":cropped,"orientationDegrees":rotation,"orientationConfidence":orient_conf,"deskewDegrees":angle,
  "originalSize":original,"processedSize":[gray.shape[1],gray.shape[0]],"coordinateSpace":"processed-image","blurMetric":round(blur,2),"smallTextScale":small_scale}}

def text_page(text,page,category,engine="PDF_TEXT"):
 lines=[{"text":line.strip(),"confidence":None,"page":page,"box":None} for line in text.splitlines() if line.strip()]
 return {"text":text,"lines":lines,"words":[],"confidence":None,"fields":parse(lines,category),"lineItems":line_items(lines),"warnings":[],"engine":engine,"page":page,"preprocessing":None}

def xml_document(path,category):
 import xml.etree.ElementTree as ET
 raw=path.read_bytes()
 if b"<!DOCTYPE" in raw.upper() or b"<!ENTITY" in raw.upper():raise ValueError("XML có khai báo không được hỗ trợ.")
 root=ET.fromstring(raw)
 tags={"SHDon":"INVOICE_NUMBER","MSHDon":"TEMPLATE_NUMBER","KHHDon":"SERIES","NLap":"INVOICE_DATE","TgTTTBSo":"TOTAL_AMOUNT","MCCQT":"LOOKUP_CODE"}
 fields=[]
 for elem in root.iter():
  tag=elem.tag.rsplit("}",1)[-1]
  code=tags.get(tag)
  if code and elem.text:
   value=normalize(code,elem.text.strip())
   fields.append({"code":code,"raw":elem.text.strip(),"value":value,"confidence":None,"page":1,"box":None,"status":"READ" if value is not None else "INVALID"})
  if tag=="NBan":
   for child in elem:
    sub=child.tag.rsplit("}",1)[-1]
    if sub in ("Ten","MST") and child.text:
     code="SELLER_NAME" if sub=="Ten" else "SELLER_TAX_CODE"
     value=normalize(code,child.text)
     fields.append({"code":code,"raw":child.text,"value":value,"confidence":None,"page":1,"box":None,"status":"READ" if value is not None else "INVALID"})
 text="\n".join((e.tag.rsplit('}',1)[-1]+": "+(e.text or '').strip()) for e in root.iter() if (e.text or '').strip() and len(e)==0)
 result=text_page(text,1,category,"XML_PARSER");result["fields"]=fields
 return [result]

def process(request):
 path=Path(request["path"])
 if request.get("op")=="preview":
  image=open_image(path);image.thumbnail((2200,2200),Image.Resampling.LANCZOS);buffer=io.BytesIO();image.save(buffer,format="JPEG",quality=88)
  return {"jpeg":base64.b64encode(buffer.getvalue()).decode("ascii")}
 if request.get("op")=="health":
  ready=all((MODELS/n).exists() for n in ["best/vie.traineddata","best/eng.traineddata","fast/vie.traineddata","fast/eng.traineddata","fast/osd.traineddata"])
  if ready and request.get("preload"):
   _get_osd();_get_api(False,"vie+eng");_get_api(False,"vie");ai_reader.predictor()
  return {"engine":ENGINE,"tesseract":tesserocr.tesseract_version(),"languages":["vie","eng"],"ai":ai_reader.status(),"modelsReady":ready}
 category=request["category"];pages=[]
 if path.suffix.lower()==".xml":pages=xml_document(path,category)
 elif path.suffix.lower()==".pdf":
  from pypdf import PdfReader
  import pypdfium2 as pdfium
  reader=PdfReader(path)
  if reader.is_encrypted:raise ValueError("PDF được đặt mật khẩu. Vui lòng gửi bản không khóa.")
  limit=min(10,int(request.get("maxPages",10)))
  if len(reader.pages)>limit:raise ValueError(f"PDF vượt giới hạn {limit} trang mỗi tệp. Hãy tách tệp theo chứng từ.")
  document=None
  try:
   for index,pdf_page in enumerate(reader.pages):
    text=pdf_page.extract_text() or ""
    if sum(c.isalpha() for c in text)>80 and text.count("\ufffd")<max(1,len(text)*.01):
     pages.append(text_page(text,index+1,category))
    else:
     if document is None:document=pdfium.PdfDocument(str(path))
     raster=document[index];scale=min(3.0,3600/max(raster.get_size()))
     bitmap=raster.render(scale=scale)
     try:pages.append(photo_page(bitmap.to_pil().convert("RGB"),index+1,category))
     finally:bitmap.close();raster.close()
  finally:
   if document:document.close()
 else:pages=[photo_page(open_image(path),1,category)]
 engine="TESSERACT" if any(p["engine"]=="TESSERACT" for p in pages) else pages[0]["engine"]
 # Single row per field/occurrence; different pages retain their own evidence.
 fields=[f for p in pages for f in p["fields"]]
 for f in fields:
  if f["box"]:f["box"]={"coordinates":f["box"],"space":"processed-image","page":f["page"]}
 confs=[p["confidence"] for p in pages if p["confidence"] is not None]
 warning_list=list(dict.fromkeys(w for p in pages for w in p["warnings"]))
 if any(f["status"] in ("MISSING","INVALID","LOW_CONFIDENCE") for f in fields):warning_list.append("FIELDS_REQUIRE_REVIEW")
 text="\n\n".join("=== Trang "+str(p["page"])+" ===\n"+p["text"]+
  ("\n=== Lượt đọc tiếng Việt, cùng ảnh gốc ===\n"+p["vietnamesePass"]["text"] if p.get("vietnamesePass") else "") for p in pages)
 if sum(c.isalnum() for c in text)<15:warning_list.append("TOO_LITTLE_TEXT")
 qr=next((p["qr"] for p in pages if p.get("qr") and p["qr"].get("found")),next((p["qr"] for p in pages if p.get("qr")),None))
 ai=[p["aiPass"] for p in pages if p.get("aiPass")]
 ai_summary={"engine":next((a["engine"] for a in ai if a.get("engine")),None),"changedWords":sum(a.get("changedWords",0) for a in ai),
  "seconds":round(sum(a.get("seconds",0) for a in ai),2),"changes":[c for a in ai for c in a.get("changes",[])][:40]} if ai else None
 return {"engine":engine,"engineVersion":ENGINE+"/"+tesserocr.tesseract_version().splitlines()[0]+("+"+ai_summary["engine"] if ai_summary and ai_summary["engine"] else ""),"templateVersion":VERSION,"ai":ai_summary,"qr":qr,
  "confidence":round(sum(confs)/len(confs),2) if confs else None,"text":text,"fields":fields,
  "lineItems":[item for p in pages for item in p["lineItems"]],"warnings":list(dict.fromkeys(warning_list)),
  "pages":[{k:v for k,v in p.items() if k not in ("fields","lineItems","text")} for p in pages],"pageCount":len(pages)}

if __name__=="__main__":
 sys.stdin.reconfigure(encoding="utf-8");sys.stdout.reconfigure(encoding="utf-8")
 if "--daemon" in sys.argv[1:]:
  out_stream=sys.stdout;sys.stdout=sys.stderr
  for raw_line in sys.stdin:
   raw_line=raw_line.strip()
   if not raw_line:continue
   req_id=None
   try:
    request=json.loads(raw_line);req_id=request.get("_id")
    if request.get("op")=="health":request.setdefault("path",".")
    reply={"_id":req_id,"result":process(request)}
   except Exception as exc:
    reply={"_id":req_id,"error":str(exc),"errorType":type(exc).__name__}
   out_stream.write(json.dumps(reply,ensure_ascii=False,allow_nan=False)+"\n")
   out_stream.flush()
 else:
  try:
   request=json.load(sys.stdin)
   if request.get("op")=="health":request.setdefault("path",".")
   print(json.dumps(process(request),ensure_ascii=False,allow_nan=False))
  except Exception as exc:
   print(json.dumps({"error":str(exc),"errorType":type(exc).__name__},ensure_ascii=False));sys.exit(1)
