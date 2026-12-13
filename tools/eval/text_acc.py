"""Exact (diacritic-sensitive) accuracy of Vietnamese text fields, before vs after the AI pass."""
import json,sys
EXP={"PATIENT_NAME":"Nguyễn Văn An","DIAGNOSIS_TEXT":"Viêm họng cấp, không đặc hiệu","SELLER_NAME":"CƠ SỞ Y TẾ MÔ PHỎNG OCR DEMO"}
LINES=["Khám chuyên khoa","Xét nghiệm","Chẩn đoán hình ảnh","Thuốc theo đơn"]
def score(path):
  with open(path, encoding='utf-8') as source:
    d=json.load(source)
  ok=tot=0;secs=[];bad=[]
  for k,v in d.items():
    if 'blur' in k: continue
    secs.append(v['seconds'])
    got={f['code']:f['value'] for f in v['fields'] if f['value']}
    for c,e in EXP.items():
      tot+=1;ok+=got.get(c)==e
      if got.get(c)!=e: bad.append((k,c,got.get(c)))
    if k.startswith('COST'):
      names=[i['description'] for i in v['lineItems']]
      for e in LINES:
        tot+=1;ok+=e in names
        if e not in names: bad.append((k,'LINE',e))
  return ok,tot,sum(secs)/len(secs),bad
for name,p in [('Tesseract only',sys.argv[1]),('Tesseract + VietOCR',sys.argv[2])]:
  ok,tot,s,bad=score(p);print(f"{name}: {ok}/{tot} = {ok/tot:.1%}, avg {s:.2f}s/doc");[print('  miss',b) for b in bad]

protected = {
  'TOTAL_AMOUNT', 'MEDICAL_DATE', 'INVOICE_DATE', 'PRESCRIPTION_DATE',
  'ADMISSION_DATE', 'DISCHARGE_DATE', 'INVOICE_NUMBER', 'SELLER_TAX_CODE',
  'TEMPLATE_NUMBER', 'SERIES', 'LOOKUP_CODE', 'ICD10_CODE',
}
with open(sys.argv[1], encoding='utf-8') as source:
  before = json.load(source)
with open(sys.argv[2], encoding='utf-8') as source:
  after = json.load(source)
if before.keys() != after.keys():
  sys.exit('The OCR reports must cover the same document variants.')

def protected_values(document):
  return {field['code']: field['value'] for field in document['fields']
          if field['code'] in protected and field['value'] not in (None, '')}

changed = 0
for name in sorted(before):
  original, updated = protected_values(before[name]), protected_values(after[name])
  for code in sorted(original.keys() | updated.keys()):
    if original.get(code) != updated.get(code):
      changed += 1
      print(f'  {name} {code}: {original.get(code)!r} -> {updated.get(code)!r}')
print(f'Changed protected fields across {len(before)} document variants: {changed}')
sys.exit(bool(changed))