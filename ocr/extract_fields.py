"""Label-driven extraction. Has no access to claim declarations or contract values."""
import re,unicodedata
from datetime import date

VERSION="vi-doc-labels-1.3"
def fold(s):
 return "".join(c for c in unicodedata.normalize("NFD",s.replace("Đ","D").replace("đ","d")) if unicodedata.category(c)!="Mn").lower()

LABELS={
 "PATIENT_NAME":r"(?:ho\s*(?:va\s*)?ten(?:\s*(?:benh\s*nhan|nguoi\s*benh|nb))?|ten\s*(?:benh\s*nhan|nguoi\s*benh)|benh\s*nhan|nguoi\s*benh)",
 "IDENTITY_NUMBER":r"(?:ma\s*dinh\s*danh|so\s*(?:cccd|cmnd|ho\s*chieu)|cccd|cmnd)",
 "POLICY_NUMBER":r"(?:so\s*hop\s*dong|ma\s*hop\s*dong)",
 "MEMBER_NUMBER":r"(?:ma\s*thanh\s*vien|ma\s*the\s*bao\s*hiem)",
 "MEDICAL_DATE":r"(?:ngay\s*kham(?:\s*benh)?)",
 "INVOICE_DATE":r"(?:ngay\s*(?:lap\s*)?hoa\s*don|ngay\s*lap)",
 "PRESCRIPTION_DATE":r"(?:ngay\s*ke\s*don)",
 "ADMISSION_DATE":r"(?:ngay\s*(?:nhap|vao)\s*vien)",
 "DISCHARGE_DATE":r"(?:ngay\s*(?:xuat|ra)\s*vien)",
 "DIAGNOSIS_TEXT":r"(?:ch[ae]n\s*doan(?:\s*ban\s*dau|\s*ra\s*vien)?)",
 "ICD10_CODE":r"(?:ma\s*(?:benh\s*)?icd[\s-]*10|icd[\s-]*10|ma\s*benh)",
 "INVOICE_NUMBER":r"(?:so\s*hoa\s*don|so\s*h[dđ])",
 "TEMPLATE_NUMBER":r"(?:mau\s*so)",
 "SERIES":r"(?:ky\s*hieu)",
 "SELLER_TAX_CODE":r"(?:ma\s*so\s*thue|mst)",
 "LOOKUP_CODE":r"(?:ma\s*tra\s*cuu)",
 "TOTAL_AMOUNT":r"(?:tong\s*(?:cong\s*)?(?:thanh\s*toan|chi\s*phi|tien|cong)|cong\s*thanh\s*tien|total(?:\s*amount)?)",
 "SELLER_NAME":r"(?:ten\s*don\s*vi\s*ban|don\s*vi\s*ban\s*hang|ten\s*nguoi\s*ban|nguoi\s*ban\s*hang)",
}
STOP=re.compile(r"\s+(?:"+"|".join(LABELS.values())+r")\s*[:：]",re.I)
DATE_FIELDS={"MEDICAL_DATE","INVOICE_DATE","PRESCRIPTION_DATE","ADMISSION_DATE","DISCHARGE_DATE"}

def normalized_date(value):
 m=re.search(r"\b(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(20\d{2}|19\d{2})\b",value)
 if m:
  try:return date(int(m[3]),int(m[2]),int(m[1])).isoformat()
  except ValueError:return None
 m=re.search(r"\b((?:19|20)\d{2})-(\d{2})-(\d{2})",value)
 if m:
  try:return date(int(m[1]),int(m[2]),int(m[3])).isoformat()
  except ValueError:return None
 m=re.search(r"ngay\s+(\d{1,2})\s+thang\s+(\d{1,2})\s+nam\s+((?:19|20)\d{2})",fold(value))
 if m:
  try:return date(int(m[3]),int(m[2]),int(m[1])).isoformat()
  except ValueError:return None
 return None

def money(value):
 m=re.search(r"(?<!\w)\d[\d.,\s]*\d|\b\d+\b",value)
 if not m:return None
 s=re.sub(r"\s+","",m[0])
 if not s:return None
 if re.fullmatch(r"\d{1,3}(?:[.,]\d{3})+(?:[.,]00)?",s):
  if re.search(r"[.,]00$",s):s=s[:-3]
  return re.sub(r"[.,]","",s)
 if re.fullmatch(r"\d+(?:[.,]\d{2})?",s):
  return s.replace(",",".") if re.search(r"[.,]\d{2}$",s) else s
 return None

def normalize(code,value):
 value=unicodedata.normalize("NFC",value).strip(" :：|;")
 if code in DATE_FIELDS:return normalized_date(value)
 if code=="TOTAL_AMOUNT":return money(value)
 if code=="ICD10_CODE":
  m=re.search(r"\b([A-TV-Z]\s*\d{2}(?:\s*[.]\s*[0-9A-Z]{1,4})?)\b",value,re.I)
  return re.sub(r"\s+","",m[1]).upper() if m else None
 if code in {"INVOICE_NUMBER","TEMPLATE_NUMBER","SERIES","SELLER_TAX_CODE","LOOKUP_CODE","POLICY_NUMBER","MEMBER_NUMBER","IDENTITY_NUMBER"}:
  m=re.match(r"[A-Za-z0-9][A-Za-z0-9._/-]*",value)
  return m[0] if m else None
 if code=="PATIENT_NAME":
  # OCR often collapses the gap between name and the adjacent age column.
  stop=re.search(r"\s+(?:tuoi|nam\s*sinh|gioi\s*tinh|dia\s*chi|dien\s*thoai)\s*[:：]",fold(value))
  if stop:value=value[:stop.start()]
  value=re.split(r"\s{2,}|[|]",value)[0].strip()
  value=value.rstrip(" .;,")
  return value if len(value)>=3 and not re.search(r"\d",value) and len(value)<150 else None
 return value if value else None

def parse(lines,category,all_fields=True):
 found={}
 for code,pattern in LABELS.items():
  if code=="INVOICE_DATE" and category!="INVOICE":continue
  hits=[]
  for line in lines:
   text=unicodedata.normalize("NFC",line["text"]);flat=fold(text)
   match=re.search(r"(?:^|\s)"+pattern+r"\s*[:：]?\s*",flat,re.I)
   if not match:continue
   if code=="PATIENT_NAME" and re.search(r"bac si|duoc si|nguoi mua|nguoi ban|nguoi lap|chu tai khoan|nguoi nop|thu ngan",flat):continue
   if code=="PATIENT_NAME" and re.search(r"\bma\s+benh\s+nhan\b",flat):continue
   if code=="TOTAL_AMOUNT" and re.search(r"truoc thue|chua thue|tong tien thue",flat):continue
   raw=text[match.end():]
   if code=="DIAGNOSIS_TEXT" and fold(raw).startswith("hinh anh"):continue
   stop=STOP.search(fold(raw))
   if stop:raw=raw[:stop.start()]
   raw=raw.strip(" :：|")
   if not raw:continue
   value=normalize(code,raw)
   if value is None:continue
   hits.append({"code":code,"raw":raw[:2000],"value":value[:2000],"confidence":line.get("confidence"),"page":line.get("page",1),"box":line.get("box"),"status":"READ"})
  if hits:
   hits.sort(key=lambda x:(x["confidence"] or 0),reverse=True)
   chosen=hits[0]
   alternatives=list(dict.fromkeys(h["value"] for h in hits))
   if len(alternatives)>1:chosen["alternatives"]=alternatives;chosen["status"]="LOW_CONFIDENCE"
   # Confidence is diagnostic only; routing is performed by the business rules.
   found[code]=chosen
 if "SELLER_NAME" not in found:
  for line in lines[:18]:
   s=line["text"].strip()
   if re.match(r"^(?:benh vien|phong kham|co so y te|trung tam y te)\b",fold(s)):
    found["SELLER_NAME"]={"code":"SELLER_NAME","raw":s,"value":s,"confidence":line.get("confidence"),"page":line.get("page",1),"box":line.get("box"),"status":"READ"}
    break
 if "ICD10_CODE" not in found:
  for line in lines:
   if re.search(r"ch[ae]n\s*doan|icd",fold(line["text"])):
    value=normalize("ICD10_CODE",line["text"])
    if value:
     found["ICD10_CODE"]={"code":"ICD10_CODE","raw":value,"value":value,"confidence":line.get("confidence"),"page":line.get("page",1),"box":line.get("box"),"status":"READ"};break
 # Vietnamese prescriptions often print an unlabelled long-form signing date
 # at the bottom. Never take a follow-up date or a drug dosage as this date.
 if category=="PRESCRIPTION" and "PRESCRIPTION_DATE" not in found:
  hits=[]
  for line in lines:
   text=unicodedata.normalize("NFC",line["text"])
   for match in re.finditer(r"\bngay\s+\d{1,2}\s+thang\s+\d{1,2}\s+nam\s+(?:19|20)\d{2}\b",fold(text)):
    if re.search(r"(?:tai\s*kham|hen\s*kham|ngay\s*sinh|sinh)\s*[:：]?\s*$",fold(text[:match.start()])):continue
    raw=text[match.start():match.end()];value=normalized_date(raw)
    if value:hits.append({"code":"PRESCRIPTION_DATE","raw":raw,"value":value,"confidence":line.get("confidence"),"page":line.get("page",1),"box":line.get("box"),"status":"READ"})
  if hits:
   found["PRESCRIPTION_DATE"]=hits[0]
   alternatives=list(dict.fromkeys(h["value"] for h in hits))
   if len(alternatives)>1:found["PRESCRIPTION_DATE"].update(alternatives=alternatives,status="LOW_CONFIDENCE")
 relevant={"INVOICE":["PATIENT_NAME","INVOICE_NUMBER","INVOICE_DATE","TOTAL_AMOUNT","SELLER_TAX_CODE","TEMPLATE_NUMBER","SERIES","SELLER_NAME","LOOKUP_CODE"],
  "COST_STATEMENT":["PATIENT_NAME","TOTAL_AMOUNT","MEDICAL_DATE","ICD10_CODE"],
  "PRESCRIPTION":["PATIENT_NAME","PRESCRIPTION_DATE","MEDICAL_DATE","DIAGNOSIS_TEXT","ICD10_CODE"],
  "DISCHARGE_SUMMARY":["PATIENT_NAME","ADMISSION_DATE","DISCHARGE_DATE","DIAGNOSIS_TEXT","ICD10_CODE"]}
 if all_fields:
  for code in relevant.get(category,[]):
   if code not in found:found[code]={"code":code,"raw":None,"value":None,"confidence":None,"page":None,"box":None,"status":"MISSING"}
 return list(found.values())

def line_items(lines):
 items=[]
 for line in lines:
  m=re.match(r"^\s*(\d{1,3})\s+(.+?)\s+(\d+(?:[.,]\d+)?)\s+(\d[\d.,]+)\s+(\d[\d.,]+)\s*$",line["text"])
  if not m:continue
  unit,total=money(m[4]),money(m[5])
  if unit is None or total is None:continue
  qty=m[3].replace(",",".")
  try:
   from decimal import Decimal
   if abs(Decimal(qty)*Decimal(unit)-Decimal(total))>Decimal("0.01"):continue
  except Exception:continue
  items.append({"lineNo":len(items)+1,"description":m[2],"quantity":qty,"unitPrice":unit,"amount":total,"page":line.get("page",1)})
 return items
