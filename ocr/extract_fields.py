"""Label-driven extraction. Has no access to claim declarations or contract values."""
import re,unicodedata
from datetime import date,timedelta
from decimal import Decimal

VERSION="vi-doc-labels-1.6"
def fold(s):
 return "".join(c for c in unicodedata.normalize("NFD",s.replace("Đ","D").replace("đ","d")) if unicodedata.category(c)!="Mn").lower()

LABELS={
 "PATIENT_NAME":r"(?:ho\s*(?:va\s*)?ten(?:\s*(?:benh\s*nhan|nguoi\s*benh|nb))?|ten\s*(?:benh\s*nhan|nguoi\s*benh)|benh\s*nhan|nguoi\s*benh)",
 "IDENTITY_NUMBER":r"(?:ma\s*dinh\s*danh|so\s*(?:cccd|cmnd|ho\s*chieu)|cccd|cmnd)",
 "POLICY_NUMBER":r"(?:so\s*hop\s*dong|ma\s*hop\s*dong)",
 "MEMBER_NUMBER":r"(?:ma\s*thanh\s*vien|ma\s*the\s*bao\s*hiem)",
 "MEDICAL_DATE":r"(?:ngay\s*kham(?:\s*benh)?)",
 "INVOICE_DATE":r"(?:ngay\s*(?:lap\s*)?hoa\s*don|ngay\s*lap|ngay\s*ban)",
 "PRESCRIPTION_DATE":r"(?:ngay\s*ke\s*don)",
 "ADMISSION_DATE":r"(?:ngay\s*(?:nhap|vao)\s*vien)",
 "DISCHARGE_DATE":r"(?:ngay\s*(?:xuat|ra)\s*vien)",
 "DIAGNOSIS_TEXT":r"(?:ch[ae]n\s*doan(?:\s*ban\s*dau|\s*ra\s*vien)?)",
 "ICD10_CODE":r"(?:ma\s*(?:benh\s*)?icd[\s-]*10|icd[\s-]*10|ma\s*benh)",
 "INVOICE_NUMBER":r"(?:s[oeb06]\s*h[o0e]a\s*don|s[oeb06]\s*phieu|s[oeb06]\s*hd)",
 "TEMPLATE_NUMBER":r"(?:mau\s*s[oae0b6])",
 "SERIES":r"(?:k[yi]\s*hieu(?:\s*hoa\s*don)?)",
 "SELLER_TAX_CODE":r"(?:ma\s*s[oeb06]\s*thue|mst)",
 "LOOKUP_CODE":r"(?:ma\s*tra\s*cuu)",
 "TOTAL_AMOUNT":r"(?:tong\s*cong\s*(?:tien\s*thanh\s*toan|vien\s*phi(?:\s*\(\s*khong\s*vat\s*\))?)|tong\s*(?:cong\s*)?(?:thanh\s*toan|chi\s*phi|tien)|tong\s*cong|cong\s*thanh\s*tien|total(?:\s*amount)?)",
 "SELLER_NAME":r"(?:ten\s*don\s*vi\s*ban|don\s*vi\s*ban\s*hang|ten\s*nguoi\s*ban|nguoi\s*ban\s*hang)",
}
BUYER_LABEL=r"(?:ho\s*(?:va\s*)?ten\s*nguoi\s*muac?|nguoi\s*muac?)"
NAME_LABEL_WORDS=("ho va ten","ho ten","nguoi mua","ten benh nhan","nguoi benh","benh nhan")
OTHER_NAME_ROLE=re.compile(r"(?:bac si|duoc si|nguoi ban|nguoi lap|chu tai khoan|nguoi nop|thu ngan)\b")
SERIES_SLASH=str.maketrans("⁄∕／","///")
STOP=re.compile(r"\s+(?:"+"|".join([*LABELS.values(),BUYER_LABEL])+r")\s*[:：]",re.I)
DATE_FIELDS={"MEDICAL_DATE","INVOICE_DATE","PRESCRIPTION_DATE","ADMISSION_DATE","DISCHARGE_DATE"}
VALIDATED_FIELDS=DATE_FIELDS|{"SELLER_TAX_CODE","TOTAL_AMOUNT","SERIES"}
LONG_DATE=re.compile(r"\bngay\s+(\d{1,2})\s+thang\s+(\d{1,2})\s+nam\s+(\d{4})\b")

def normalized_date(value):
 iso=re.search(r"\b(\d{4})-(\d{2})-(\d{2})\b",value)
 if iso:year,month,day=map(int,iso.groups())
 else:
  local=re.search(r"\b(\d{1,2})\s*([/.-])\s*(\d{1,2})\s*\2\s*(\d{4})\b",value)
  if local:day,month,year=map(int,(local[1],local[3],local[4]))
  else:
   local=LONG_DATE.search(fold(value))
   if not local:return None
   day,month,year=map(int,local.groups())
 try:parsed=date(year,month,day)
 except ValueError:return None
 return parsed.isoformat() if date(1990,1,1)<=parsed<=date.today()+timedelta(days=1) else None

def money(value):
 s=re.sub(r"\s+"," ",value.strip())
 grouped=re.fullmatch(r"([0-9]{1,3}(?P<sep>[., ])[0-9]{3}(?:(?P=sep)[0-9]{3})*)(?:[.,]([0-9]{1,2}))?",s)
 if grouped:
  whole=grouped[1].replace(grouped["sep"],"")
  return whole if grouped[3] in (None,"00") else whole+"."+grouped[3]
 if re.fullmatch(r"[0-9]+(?:[.,][0-9]{1,2})?",s):return s.replace(",",".")
 return None

def near_label(text,label):
 if text==label:return True
 if len(text)==len(label):return sum(a!=b for a,b in zip(text,label))==1
 shorter,longer=sorted((text,label),key=len)
 if len(longer)-len(shorter)!=1:return False
 mismatch=next((i for i,(a,b) in enumerate(zip(shorter,longer)) if a!=b),len(shorter))
 return shorter==longer[:mismatch]+longer[mismatch+1:]


def strip_name_labels(value):
 while True:
  flat=fold(value)
  words=list(re.finditer(r"[a-z]+",flat))[:3]
  for label in NAME_LABEL_WORDS:
   count=len(label.split())
   if len(words)<count:continue
   end=words[count-1].end()
   fragment=flat[:end]
   compact="".join(fragment.split())
   target=label.replace(" ","")
   remaining=value[end:].lstrip(" \t:：|.,;-")
   if re.fullmatch(r"[a-z]+(?:\s+[a-z]+)*",fragment) and (compact==target or (remaining and near_label(compact,target))):
    value=remaining
    break
  else:return value


def normalize(code,value):
 value=unicodedata.normalize("NFC",value).strip(" :：|;")
 if code in DATE_FIELDS:return normalized_date(value)
 if code=="TOTAL_AMOUNT":
  currency=r"(?:vnd|vnđ|đồng|đ|₫)"
  value=re.sub(r"^\(\s*"+currency+r"\s*\)\s*[:：]?\s*","",value,flags=re.I)
  value=re.sub(r"\s*"+currency+r"\s*$","",value,flags=re.I)
  amount=money(value)
  return amount if amount and 0<Decimal(amount)<=10_000_000_000 else None
 if code=="SELLER_TAX_CODE":
  token=value.split(maxsplit=1)[0].rstrip(",;") if value else ""
  return token if re.fullmatch(r"(?:[0-9]{10}(?:-?[0-9]{3})?|MST-DEMO-[0-9]+)",token,re.I) else None
 if code=="ICD10_CODE":
  m=re.search(r"\b([A-TV-Z]\s*\d{2}(?:\s*[.]\s*[0-9A-Z]{1,4})?)\b",value,re.I)
  return re.sub(r"\s+","",m[1]).upper() if m else None
 if code=="SERIES":
  value=re.sub(r"\s*/\s*","/",value.translate(SERIES_SLASH))
  match=re.match(r"[A-Za-z0-9][A-Za-z0-9._/-]*",value)
  if not match:return None
  if match.end()<len(value) and value[match.end()].isalnum():return None
  token=match[0]
  if "/" in token and not re.fullmatch(r"[A-Za-z0-9._-]+(?:/[A-Za-z0-9]+)+",token):return None
  return token
 if code in {"INVOICE_NUMBER","TEMPLATE_NUMBER","LOOKUP_CODE","POLICY_NUMBER","MEMBER_NUMBER","IDENTITY_NUMBER"}:
  m=re.match(r"[A-Za-z0-9][A-Za-z0-9._/-]*",value)
  return m[0] if m else None
 if code=="PATIENT_NAME":
  value=strip_name_labels(value)
  if OTHER_NAME_ROLE.match(fold(value)):return None
  # OCR often collapses the gap between name and the adjacent age column.
  stop=re.search(r"\s+(?:tuoi|nam\s*sinh|gioi\s*tinh|dia\s*chi|dien\s*thoai)\s*[:：]",fold(value))
  if stop:value=value[:stop.start()]
  value=re.split(r"\s{2,}|[|]",value)[0].strip()
  value=value.rstrip(" .;,")
  return value if len(value)>=3 and not re.search(r"\d",value) and len(value)<150 else None
 return value if value else None

def field_hit(code,raw,line):
 value=normalize(code,raw)
 if value is None and code not in VALIDATED_FIELDS:return None
 # Malformed values remain visible as raw OCR evidence and are never published
 # as normalized values to the downstream document rules.
 return {"code":code,"raw":raw[:2000],"value":value[:2000] if value is not None else None,"confidence":line.get("confidence"),
         "page":line.get("page",1),"box":line.get("box"),"status":"READ" if value is not None else "INVALID"}

def choose_hit(hits):
 if not hits:return None
 hits.sort(key=lambda hit:(hit["value"] is not None,hit["confidence"] or 0),reverse=True)
 chosen=hits[0]
 alternatives=list(dict.fromkeys(hit["value"] for hit in hits if hit["value"] is not None))
 if len(alternatives)>1:chosen.update(alternatives=alternatives,status="LOW_CONFIDENCE")
 return chosen


def recover_series(current,candidate):
 """Use a second OCR pass to resolve slash evidence in a series."""
 value=current["value"]
 if value and "/" in value:return None
 raw=(candidate["raw"] or "").translate(SERIES_SLASH)
 prefix,slash,_=raw.partition("/")
 prefix=prefix.strip()
 if candidate["status"]=="INVALID" and slash and value==prefix:
  return {**candidate,"status":"LOW_CONFIDENCE"}
 if candidate["status"]!="READ":return None
 if not value:
  current_prefix,current_slash,_=(current["raw"] or "").translate(SERIES_SLASH).partition("/")
  if slash and current_slash and prefix and current_prefix.strip()==prefix:return candidate
  # A standalone fallback reading still needs corroboration from the
  # selected pass. Keep its raw text available for review.
  return {**candidate,"value":None,"status":"LOW_CONFIDENCE"}
 if slash and prefix and (value==prefix or (prefix.isalpha() and value.startswith(prefix))):
  return candidate
 return None

def right_cell(line,lines):
 box=line.get("box")
 if not box:return None
 cells=[]
 for other in lines:
  right=other.get("box")
  if not right or line.get("page",1)!=other.get("page",1) or right[0]<box[2]:continue
  overlap=min(box[3],right[3])-max(box[1],right[1])
  if overlap>=.6*min(box[3]-box[1],right[3]-right[1]):cells.append(other)
 if cells:return min(cells,key=lambda cell:cell["box"][0])
 return None

def parse(lines,category,all_fields=True,items=None):
 found={}
 for code,pattern in LABELS.items():
  if code=="INVOICE_DATE" and category!="INVOICE":continue
  hits=[]
  buyer_hits=[]
  if code=="PATIENT_NAME" and category=="INVOICE":pattern=BUYER_LABEL+"|"+pattern
  for line in lines:
   text=unicodedata.normalize("NFC",line["text"]);flat=fold(text)
   match=re.search(r"(?:^|\s)(?P<label>"+pattern+r")(?!\w)\s*[:：]?\s*",flat,re.I)
   if not match:continue
   buyer=code=="PATIENT_NAME" and re.fullmatch(BUYER_LABEL,match["label"]) is not None
   if code=="PATIENT_NAME":
    if category!="INVOICE" and re.match(r"nguoi\s*mua[c]?\b",flat[match.end():]):continue
    if re.search(r"\bma\s+benh\s+nhan\b",flat):continue
   if code=="TOTAL_AMOUNT" and re.search(r"truoc thue|chua thue|tong tien thue",flat):continue
   raw=text[match.end():]
   if code=="DIAGNOSIS_TEXT" and fold(raw).startswith("hinh anh"):continue
   if code=="SERIES" and re.match(r"hoa\s*d",fold(raw)):continue
   start=len(raw)-len(strip_name_labels(raw)) if code=="PATIENT_NAME" else 0
   stop=STOP.search(fold(raw),start)
   if stop:raw=raw[:stop.start()]
   raw=raw.strip(" :：|")
   if code=="SERIES":
    cell=right_cell(line,lines)
    if cell:
     separator=cell["text"].strip(" :：|").translate(SERIES_SLASH)
     current=raw.translate(SERIES_SLASH)
     if not raw or (re.fullmatch(r"[A-Za-z0-9._-]+",current) and separator.startswith("/")):
      raw=f"{raw} {cell['text']}".strip()
     elif current.endswith("/") and re.fullmatch(r"[A-Za-z0-9]+",separator):
      raw=f"{raw} {separator}"
   if not raw and (category=="INVOICE" and code in {"PATIENT_NAME","TOTAL_AMOUNT","INVOICE_NUMBER","TEMPLATE_NUMBER","SELLER_TAX_CODE","INVOICE_DATE","LOOKUP_CODE"} or category=="COST_STATEMENT" and code in {"PATIENT_NAME","TOTAL_AMOUNT","MEDICAL_DATE","ICD10_CODE"}):
    cell=right_cell(line,lines)
    if cell:raw=cell["text"];line=cell
   if not raw:continue
   hit=field_hit(code,raw,line)
   if hit:(buyer_hits if buyer else hits).append(hit)
  chosen=choose_hit(hits or buyer_hits)
  if chosen:found[code]=chosen
 if category=="INVOICE" and "INVOICE_DATE" not in found:
  hits=[]
  for index,line in enumerate(lines):
   title=fold(line["text"]).strip()
   if not re.match(r"^hoa\s*don\b",title):continue
   for candidate in lines[index:index+5]:
    if candidate.get("page",1)!=line.get("page",1):break
    text=unicodedata.normalize("NFC",candidate["text"])
    match=LONG_DATE.search(fold(text))
    if not match or (candidate is not line and text[:match.start()].strip(" :,-")):continue
    hits.append(field_hit("INVOICE_DATE",text[match.start():match.end()],candidate))
  chosen=choose_hit(hits)
  if chosen:found["INVOICE_DATE"]=chosen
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
   for match in LONG_DATE.finditer(fold(text)):
    if re.search(r"(?:tai\s*kham|hen\s*kham|ngay\s*sinh|sinh)\s*[:：]?\s*$",fold(text[:match.start()])):continue
    hits.append(field_hit("PRESCRIPTION_DATE",text[match.start():match.end()],line))
  chosen=choose_hit(hits)
  if chosen:found["PRESCRIPTION_DATE"]=chosen
 total=found.get("TOTAL_AMOUNT")
 if total and total["value"] is not None:
  check_total(total,line_items(lines) if items is None else items)
 relevant={"INVOICE":["PATIENT_NAME","INVOICE_NUMBER","INVOICE_DATE","TOTAL_AMOUNT","SELLER_TAX_CODE","TEMPLATE_NUMBER","SERIES","SELLER_NAME","LOOKUP_CODE"],
  "COST_STATEMENT":["PATIENT_NAME","TOTAL_AMOUNT","MEDICAL_DATE","ICD10_CODE"],
  "PRESCRIPTION":["PATIENT_NAME","PRESCRIPTION_DATE","MEDICAL_DATE","DIAGNOSIS_TEXT","ICD10_CODE"],
  "DISCHARGE_SUMMARY":["PATIENT_NAME","ADMISSION_DATE","DISCHARGE_DATE","DIAGNOSIS_TEXT","ICD10_CODE"]}
 if all_fields:
  for code in relevant.get(category,[]):
   if code not in found:found[code]={"code":code,"raw":None,"value":None,"confidence":None,"page":None,"box":None,"status":"MISSING"}
 return list(found.values())

def check_total(total,items):
 if items:
  items_sum=sum(Decimal(item["amount"]) for item in items)
  diff=abs(items_sum-Decimal(total["value"]))
  if diff>1000:
   # Preserve the printed total so rules do not misreport it as missing;
   # flag the mismatch with both totals for staff review.
   total.update(status="LOW_CONFIDENCE",reason="LINE_ITEMS_TOTAL_MISMATCH",
                itemsTotal=str(items_sum),difference=str(diff))

def check_invoice_lookup(fields):
 invoice=next((f for f in fields if f["code"]=="INVOICE_NUMBER" and f.get("value")),None)
 lookup=next((f for f in fields if f["code"]=="LOOKUP_CODE" and f.get("value")),None)
 if not invoice or not lookup or not invoice["value"].isdigit() or len(invoice["value"])<6:return
 m=re.search(r"[-_](\d+)$",lookup["value"])
 if not m or len(m[1])!=len(invoice["value"]):return
 suffix=m[1]
 if suffix!=invoice["value"] and sum(a!=b for a,b in zip(invoice["value"],suffix))<=2:
  alts=sorted({invoice["value"],suffix,*(invoice.get("alternatives") or ())})
  invoice.update(status="LOW_CONFIDENCE",alternatives=alts,reason="INVOICE_LOOKUP_MISMATCH")

PRICE_COLUMN=re.compile(r"\bdon\s*gia\b")
QTY_COLUMN=re.compile(r"\b(?:so\s*luong|sl)\b")
ROW_HEADER=re.compile(r"\b(?:stt|ten\s*(?:dich\s*vu|hang)|dich\s*vu|thanh\s*tien)\b")
ROW_NUMBER=re.compile(r"^([0-9]{1,3})(?:[.)]\s*|\s+|(?=[^\W\d_]))")
ROW_MARK=re.compile(r"^(?:[IlÏÌ¡]+|[|[\]]|[sS])\s+(?=[^\W\d_]|=)")
ROW_END=re.compile(r"(?:^|\s)(?:tong\s*cong|tong\s*(?:thanh\s*toan|tien|chi\s*phi)|cong\s*(?:truoc|thanh\s*tien)|nguoi\s*lap|bang\s*chu|subtotal|total)\b")
UNIT_SUFFIX=re.compile(r"\s+(?:vien|goi|lo|ong|hop|vi|tuyp|chai|tui|chiec|cai|lieu|lan|bo|cap|ml|mg|gam)\s*$")
NUMERIC_CELL=re.compile(r"[0-9][0-9.,]*")
SPACED_MONEY=re.compile(r"([0-9]{1,3}(?:[., ][0-9]{3})+)(?:[.,]([0-9]{1,2}))?")


def same_row(a,b):
 shorter,taller=sorted((a[3]-a[1],b[3]-b[1]))
 return shorter>0 and taller<=2.5*shorter and abs((a[1]+a[3])-(b[1]+b[3]))<=.9*taller


def table_rows(lines):
 """Join horizontally separated OCR cells on the same physical row."""
 if not lines or not all(line.get("box") for line in lines):return lines
 bands=[]
 for line in sorted(lines,key=lambda line:(line.get("page",1),line["box"][1]+line["box"][3])):
  box=line["box"]
  page=line.get("page",1)
  for band in reversed(bands):
   anchor=band[0]
   if anchor.get("page",1)!=page or not same_row(box,anchor["box"]):continue
   if all(box[0]>=cell["box"][2] or box[2]<=cell["box"][0] for cell in band):
    band.append(line)
    break
  else:bands.append([line])
 rows=[]
 for band in bands:
  cells=sorted(band,key=lambda line:line["box"][0])
  boxes=[line["box"] for line in cells]
  rows.append({**cells[0],"text":"  ".join(line["text"] for line in cells),
               "box":[boxes[0][0],min(b[1] for b in boxes),boxes[-1][2],max(b[3] for b in boxes)]})
 return rows


def row_text(text):
 text=unicodedata.normalize("NFC",text)
 text=re.sub(r"[|¦]+","  ",text).strip(" \t[]")
 return re.sub(r"(?<=\d)([.,])[ \t]+(?=\d{3}\b)",r"\1",text)


def row_money(tokens):
 value=" ".join(tokens)
 result=money(value)
 match=SPACED_MONEY.fullmatch(value) if result is None and " " in value else None
 if match and not ("." in match[1] and "," in match[1]):
  # OCR can substitute a space for one of the thousands separators.
  result=re.sub(r"[., ]","",match[1])
  if match[2] and match[2]!="00":result+="."+match[2]
 return result


def item_values(text,price_first):
 tokens=list(re.finditer(r"\S+",text))
 tail=[]
 for token in reversed(tokens):
  if not NUMERIC_CELL.fullmatch(token[0]) or len(tail)==9:break
  tail.append(token)
 tail.reverse()
 # Prefer the printed cell boundaries. Only regroup numeric chunks when
 # fewer merges cannot produce an arithmetically valid row.
 for count in range(3,len(tail)+1):
  cells=tail[-count:]
  description=text[:cells[0].start()].strip()
  if not any(c.isalpha() for c in description):continue
  matches=set()
  for price_chunks in range(1,count-1):
   qty_index=price_chunks if price_first else 0
   price_start=0 if price_first else 1
   qty=cells[qty_index][0].rstrip(".,").replace(",",".")
   if not re.fullmatch(r"[0-9]+(?:\.[0-9]+)?",qty) or Decimal(qty)<=0:continue
   price=row_money([c[0] for c in cells[price_start:price_start+price_chunks]])
   amount=row_money([c[0].rstrip(".,") for c in cells[price_chunks+1:]])
   if price is None or amount is None:continue
   total=Decimal(amount)
   tolerance=Decimal(1) if total==total.to_integral_value() else Decimal("0.01")
   if abs(Decimal(qty)*Decimal(price)-total)<=tolerance:
    matches.add((qty,price,amount))
  if len(matches)>1:return None
  if matches:
   qty,price,amount=matches.pop()
   description=" ".join(description.split())
   unit=UNIT_SUFFIX.search(fold(description))
   if unit:description=description[:unit.start()]
   return {"description":description,"quantity":qty,"unitPrice":price,"amount":amount}
 return None


def adjacent_rows(first,second):
 a,b=first.get("box"),second.get("box")
 if not a or not b:return True
 return 0<=b[1]-a[1]<=2*max(a[3]-a[1],b[3]-b[1])


def cost_rows(lines,default_order=False):
 items=[]
 price_first=default_order
 in_table=False
 pending=None
 previous=None
 for line in lines:
  page=line.get("page",1)
  if previous is None or page!=previous.get("page",1):
   price_first=default_order
   in_table=False
   pending=None
  prior=previous
  previous=line
  text=row_text(line["text"])
  flat=fold(text)
  price,qty=PRICE_COLUMN.search(flat),QTY_COLUMN.search(flat)
  if (price and qty) or (ROW_HEADER.search(flat) and re.match(r"(?:s[ti]{1,2}\b|ten\s|dich\s*vu)",flat)):
   if price and qty:price_first=price.start()<qty.start()
   in_table=True
   pending=None
   continue
  if ROW_END.search(flat):
   in_table=False
   pending=None
   continue
  number=ROW_NUMBER.match(text)
  mark=ROW_MARK.match(line["text"].strip()) if in_table and number is None else None
  if (number and int(number[1]) and any(c.isalpha() for c in text[number.end():])) or mark:
   body=text[number.end():] if number else row_text(line["text"].strip()[mark.end():]).lstrip("= -")
   item=item_values(body,price_first)
   numeric_chunks=sum(NUMERIC_CELL.fullmatch(word) is not None for word in body.split())
   pending=(line,body,numeric_chunks) if not item and numeric_chunks<3 else None
  elif pending and adjacent_rows(pending[0],line):
   item=item_values(f"{pending[1]} {text}",price_first) if not pending[2] or not any(c.isalpha() for c in text) else None
   pending=None
  else:
   pending=None
   # A wrap below the amounts must be an indented fragment near the
   # item, with its box contained in the left (description) part.
   box=line.get("box")
   prior_box=prior.get("box") if prior else None
   if items and items[-1][0] is prior and items[-1][1]["page"]==page and box and prior_box and adjacent_rows(prior,line):
    right=prior_box[0]+(prior_box[2]-prior_box[0])/2
    if prior_box[0]<box[0]<box[2]<=right and re.fullmatch(r"[^\W\d_][\w\s.,()/+-]*",text):
     items[-1][1]["description"]+=" "+" ".join(text.split())
   continue
  if item:items.append((line,{**item,"page":page}))
 return items


def same_item_row(evidence,item,source,other):
 return (item["page"]==other["page"] and evidence.get("box") and source.get("box")
         and same_row(evidence["box"],source["box"]))


def line_items(lines,alternate_lines=(),total=None):
 sources=[]
 orders=set()
 for candidate in (lines,*alternate_lines):
  sources.append(candidate)
  grouped=table_rows(candidate)
  if grouped is not candidate:sources.append(grouped)
  for line in grouped:
   flat=fold(line["text"])
   price,qty=PRICE_COLUMN.search(flat),QTY_COLUMN.search(flat)
   if price and qty:orders.add(price.start()<qty.start())
 passes=[cost_rows(source,orders=={True}) for source in sources]
 ranked=sorted(enumerate(passes),key=lambda entry:len(entry[1]),reverse=True)
 rows=ranked[0][1].copy()
 reconciled=None
 if total is not None:
  target=Decimal(total)
  # A printed total can distinguish conflicting OCR passes. Prefer an
  # exact match and retain the most complete pass for rounded totals.
  reconciled=next(((i,p) for i,p in ranked if p and sum(Decimal(item["amount"]) for _,item in p)==target),None)
 if reconciled:
  index,selected=reconciled
  rows=[]
  for evidence,item in selected:
   # Earlier full-page passes may preserve the description where a table
   # retry finds better numeric coverage. Require matching numeric cells.
   description=next((other["description"] for earlier in passes[:index] for source,other in earlier
                     if same_item_row(evidence,item,source,other) and
                     all(Decimal(item[k])==Decimal(other[k]) for k in ("quantity","unitPrice","amount"))),
                    item["description"])
   rows.append((evidence,{**item,"description":description}))
 else:
  for _,candidate in ranked:
   for evidence,item in candidate:
    if evidence.get("box") and not any(same_item_row(evidence,item,source,other) for source,other in rows):
     rows.append((evidence,item))
 if rows and all(source.get("box") for source,_ in rows):
  rows.sort(key=lambda row:(row[1]["page"],row[0]["box"][1]+row[0]["box"][3]))
 return [{"lineNo":index,**item} for index,(_,item) in enumerate(rows,1)]
