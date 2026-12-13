'use strict';
const {validateDocuments}=require('./document-validation');
// Pure business decisions. Engine confidence never participates in a rule.
const date=v=>v?String(v).slice(0,10):null;
const name=v=>String(v??'').normalize('NFD').replace(/\p{M}/gu,'').replace(/[đĐ]/g,'d').trim().replace(/\s+/g,' ').toUpperCase();
const key=v=>String(v??'').normalize('NFC').trim().toUpperCase();
const invoiceKeys=['TemplateNumber','Series','InvoiceNumber','SellerTaxCode'];
const days=(a,b)=>(Date.parse(date(a))-Date.parse(date(b)))/86400000;
const codes={TemplateNumber:'TEMPLATE_NUMBER',Series:'SERIES',InvoiceNumber:'INVOICE_NUMBER',SellerTaxCode:'SELLER_TAX_CODE',InvoiceDate:'INVOICE_DATE',SellerName:'SELLER_NAME',PatientName:'PATIENT_NAME',TotalAmount:'TOTAL_AMOUNT',LookupCode:'LOOKUP_CODE'};
function value(doc,code,canonical=v=>v){if((doc.fields||[]).some(f=>{if(f.FieldCode!==code)return false;try{return new Set(JSON.parse(f.Alternatives||'[]').map(canonical)).size>1;}catch{return false;}}))return null;const a=[...new Set((doc.fields||[]).filter(f=>f.FieldCode===code&&f.ValueStatus!=='INVALID'&&f.NormalizedValue!=null&&String(f.NormalizedValue).trim()).map(f=>String(f.NormalizedValue).normalize('NFC').trim()))];return a.length&&new Set(a.map(canonical)).size===1?a[0]:null;}
function invoice(doc){const limits={TemplateNumber:40,Series:40,InvoiceNumber:60,SellerTaxCode:30,LookupCode:150};return {DocumentFileId:doc.DocumentFileId,...Object.fromEntries(Object.entries(codes).map(([k,c])=>{const v=value(doc,c);return [k,limits[k]&&v?.length>limits[k]?null:v];}))};}
function invoiceIdentity(invoice){
 const parts=invoiceKeys.map(k=>key(invoice[k]));
 return parts.every(Boolean)?JSON.stringify(parts):null;
}
function sameInvoice(a,b){const identity=invoiceIdentity(a);return identity!==null&&identity===invoiceIdentity(b);}
function activeDocuments(docs){return (docs||[]).filter(d=>!d.Superseded);}
const cents=v=>/^\d+(\.\d{1,2})?$/.test(v??'')?BigInt(String(v).replace(/\..*$/,''))*100n+BigInt((String(v).split('.')[1]||'').padEnd(2,'0')):null;
const sum=values=>values.reduce((total,value)=>total+value,0n);
const money=value=>value==null?null:(value/100n)+'.'+String(value%100n).padStart(2,'0');

function invoiceBills(docs){
 const groups=new Map();
 for(const doc of docs){
  const snapshot=invoice(doc),identity=invoiceIdentity(snapshot);
  const groupKey=identity??('file:'+doc.DocumentFileId);
  if(!groups.has(groupKey))groups.set(groupKey,{identity,pages:[],snapshots:[]});
  const group=groups.get(groupKey);
  group.pages.push(doc);
  group.snapshots.push(snapshot);
 }
 return [...groups.values()].map(group=>{
  const totals=new Set(group.snapshots.map(i=>cents(i.TotalAmount)).filter(v=>v!==null));
  const snapshot={...group.snapshots[0]};
  for(const field of ['InvoiceDate','SellerName','PatientName','LookupCode'])
   snapshot[field]=group.snapshots.find(i=>i[field])?.[field]??null;
  snapshot.TotalAmount=totals.size===1?money([...totals][0]):null;
  return {...group,snapshot,conflictingTotal:totals.size>1};
 });
}

function billAmounts(bills,statements){
 const invoiceTotals=bills.map(b=>cents(b.snapshot.TotalAmount));
 const invoiceTotal=invoiceTotals.length&&invoiceTotals.every(v=>v!==null)?money(sum(invoiceTotals)):null;
 const pageTotals=statements.map(d=>cents(value(d,'TOTAL_AMOUNT')));
 const totals=[...new Set(pageTotals.filter(v=>v!==null))];
 let issue=null,statementTotal=null;
 if(bills.some(b=>!b.identity)&&bills.length>1)
  issue='Chưa xác định các ảnh thuộc cùng hóa đơn hay nhiều hóa đơn. Cần kiểm tra bốn khóa hóa đơn.';
 else if(bills.some(b=>b.conflictingTotal))
  issue='Các ảnh của cùng hóa đơn có tổng tiền mâu thuẫn. Cần đối chiếu bản gốc.';
 else if(bills.length<=1&&totals.length===1)statementTotal=money(totals[0]);
 else if(bills.length<=1&&totals.length>1)
  issue='Các trang bảng kê có tổng tiền mâu thuẫn. Cần xác minh tổng của toàn bộ bảng kê.';
 else if(totals.length&&invoiceTotal!==null){
  // With several bills, a distinct matching total can associate a statement
  // page to its bill. An unlabelled continuation or equal totals cannot.
  if(totals.length===bills.length&&new Set(invoiceTotals).size===bills.length&&
     pageTotals.every(v=>v!==null)&&totals.every(v=>invoiceTotals.includes(v)))statementTotal=money(sum(totals));
  else issue='Chưa ghép được các trang bảng kê với từng hóa đơn. Cần xác minh chứng từ của từng hóa đơn.';
 }
 return {invoiceTotal,statementTotal,issue};
}
function assess(input){
 const {submission:s,policy:p,ruleset:r,health=[],diseases=[],definitions}=input,docs=activeDocuments(input.docs);
 const checks=[],comparisons=[];
 function add(code,outcome,details,evidence={}){checks.push({code,outcome,details,evidence});}
 function compare(code,leftSource,left,rightSource,right,normalize=v=>String(v).trim(),predicate=(a,b)=>a===b){
  const result=left==null||right==null?'MISSING':predicate(normalize(left),normalize(right))?'MATCH':'MISMATCH';
  comparisons.push({code,leftSource,left:left==null?null:String(left),rightSource,right:right==null?null:String(right),result});return result;
 }
 const event=date(s.VisitDate||s.AdmissionDate),clinicalType=s.TreatmentType==='INPATIENT'?'DISCHARGE_SUMMARY':'PRESCRIPTION';
 const clinical=docs.filter(d=>d.DocumentTypeCode===clinicalType),inv=docs.filter(d=>d.DocumentTypeCode==='INVOICE'),costs=docs.filter(d=>d.DocumentTypeCode==='COST_STATEMENT');
 add('R1_1',p.StatusAtEvent==null?'UNKNOWN':p.StatusAtEvent==='ACTIVE'?'PASS':'FAIL',p.StatusAtEvent?`Trạng thái hợp đồng tại ${event}: ${p.StatusAtEvent}.`:'Không có lịch sử trạng thái hợp đồng tại ngày sự kiện.');
 const memberOk=!!p.MemberNumber&&p.PolicyId===p.MemberPolicyId&&key(s.DeclaredMemberNumber)===key(p.MemberNumber)&&key(s.DeclaredPolicyNumber)===key(p.PolicyNumber)&&name(s.DeclaredFullName)===name(p.InsuredName)&&(!s.DeclaredIdentityNumber||key(s.DeclaredIdentityNumber)===key(p.IdentityNumber));
 add('R1_2',memberOk?'PASS':'FAIL',memberOk?'Người khai báo thuộc đúng hợp đồng và thông tin định danh khớp.':'Thông tin người được bảo hiểm không khớp hợp đồng.');
 const covered=event&&date(p.EffectiveDate)<=event&&event<=date(p.ExpiryDate)&&date(p.CoverageStart)<=event&&event<=date(p.CoverageEnd);
 add('R1_3',covered?'PASS':'FAIL',covered?'Ngày sự kiện nằm trong thời hạn hợp đồng và quyền lợi thành viên.':'Ngày sự kiện nằm ngoài thời hạn hợp đồng hoặc quyền lợi thành viên.');
 const icds=[...new Set([...clinical,...costs].flatMap(d=>{const values=[value(d,'ICD10_CODE')];for(const f of d.fields||[])if(f.FieldCode==='ICD10_CODE'&&f.Alternatives){try{values.push(...JSON.parse(f.Alternatives));}catch{}}return values;}).filter(Boolean).map(key))];
 const disease=icds.length===1?diseases.find(d=>key(d.DiseaseCode)===icds[0]):null;
 const elapsed=days(event,[date(p.EffectiveDate),date(p.CoverageStart)].sort().at(-1));
 for(const [code,group,waiting] of [['R2_1','COMMON',r.CommonWaitingDays],['R2_2','SPECIAL',r.SpecialWaitingDays]]){
  add(code,!disease?'UNKNOWN':disease.WaitingClass!==group?'NOT_APPLICABLE':elapsed>=waiting?'PASS':'FAIL',!disease?'Thiếu, mâu thuẫn hoặc chưa cấu hình mã ICD-10; không tự gán nhóm bệnh.':disease.WaitingClass!==group?'Không áp dụng cho nhóm bệnh này.':`Mã ${icds[0]}: ${elapsed} ngày từ ngày bắt đầu bảo hiểm; yêu cầu tối thiểu ${waiting} ngày.`,{icds,elapsed,waiting});
 }
 const accident=/tai nạn|tai nan/i.test([s.DiagnosisText,...clinical.map(d=>value(d,'DIAGNOSIS_TEXT'))].join(' '));
 add('R2_3',!disease?'UNKNOWN':disease.IsExcluded?(accident?'UNKNOWN':'FAIL'):'PASS',!disease?'Chưa xác định được phân nhóm/loại trừ cho mã ICD-10.':disease.IsExcluded?(accident?'Có thông tin tai nạn; cần xác minh ngoại lệ trước khi kết luận loại trừ.':disease.ExclusionReason||'Mã ICD-10 thuộc danh mục loại trừ demo.'):'Mã ICD-10 không thuộc danh mục loại trừ demo.');
 const declared=disease&&health.some(h=>key(h.DiseaseCode)===icds[0]&&date(h.DeclaredOn)<=date(p.EffectiveDate));
 add('R2_4',!disease?'UNKNOWN':disease.IsChronic&&!declared?'FAIL':'PASS',!disease?'Chưa đủ mã bệnh để kiểm tra bệnh có sẵn.':disease.IsChronic&&!declared?'Mã bệnh mạn tính chưa có trong khai báo y tế trước ngày sự kiện; cần xác minh tiền sử, chưa kết luận gian lận.':'Không phát hiện cảnh báo bệnh mạn tính chưa khai báo theo dữ liệu demo.');
 const requirements=input.requirements||['INVOICE','COST_STATEMENT',clinicalType].map(DocumentTypeCode=>({DocumentTypeCode,MinimumCount:1}));
 const missing=requirements.filter(t=>docs.filter(d=>d.DocumentTypeCode===t.DocumentTypeCode).length<t.MinimumCount);
 add('R4_0',missing.length?'FAIL':'PASS',missing.length?'Thiếu chứng từ bắt buộc: '+missing.map(d=>d.DocumentTypeCode).join(', '):'Đủ bộ chứng từ bắt buộc theo loại điều trị.',{missing});
 const unreadable=docs.filter(d=>d.StatusCode!=='SUCCEEDED'||!(d.HasLines||(d.fields||[]).some(f=>f.NormalizedValue)));
 add('R4_3_QUALITY',unreadable.length?'FAIL':'PASS',unreadable.length?'Không đọc được dữ liệu từ một số chứng từ; cần gửi lại bản rõ nội dung.':'Đã đọc được dữ liệu chứng từ. Điểm OCR không dùng để phân luồng.',{files:unreadable.map(d=>d.DocumentFileId)});
 const documentValidation=validateDocuments(docs,s.TreatmentType,value);
 add('R4_0_TYPE',documentValidation.wrong.length?'FAIL':'PASS',documentValidation.describeWrong||'Không phát hiện chứng từ sai loại hoặc cùng nội dung giữa các loại.',{issues:documentValidation.wrong});
 add('R4_0_FIELDS',documentValidation.missing.length?'FAIL':'PASS',documentValidation.describeMissing||'Đã đọc được các trường thiết yếu theo loại chứng từ.',{issues:documentValidation.missing});
 const bills=invoiceBills(inv),invoices=bills.map(b=>b.snapshot),matches=input.duplicates||[];
 const paid=matches.filter(m=>m.status==='PAID'),open=matches.filter(m=>!['PAID','REJECTED','DRAFT'].includes(m.status));
 const complete=bills.length&&bills.every(b=>b.identity);
 add('R4_1',paid.length?'FAIL':complete?'PASS':'UNKNOWN',paid.length?'Hóa đơn trùng với hồ sơ đã chi trả: '+paid.map(m=>m.number).join(', '):complete?'Không trùng hóa đơn của hồ sơ đã chi trả.':'Thiếu bộ bốn khóa hóa đơn; chưa thể kiểm tra trùng.',{matches:paid});
 add('R4_1_OPEN',open.length?'FAIL':complete?'PASS':'UNKNOWN',open.length?'Hóa đơn đang được xử lý tại hồ sơ khác: '+open.map(m=>m.number).join(', ')+'. Cần nhân viên kiểm tra.':complete?'Không trùng với hồ sơ khác đang xử lý.':'Chưa đủ khóa để kiểm tra trùng hồ sơ đang xử lý.',{matches:open});
 const tax=input.tax||[],bad=tax.filter(t=>['CANCELLED','REPLACED','NOT_FOUND'].includes(t.status));
 // CK: API thuế trả tổng tiền gốc -> so với tổng tiền đọc trên hóa đơn (chặn chữ in bị sửa hoặc OCR đọc sai số tiền).
 const vnd=c=>new Intl.NumberFormat('vi-VN').format(Number(c/100n))+' ₫';
 const amountMismatch=tax.filter(t=>t.status==='VALID'&&t.official?.totalAmount!=null).map(t=>{
  const inv=invoices.find(i=>i.DocumentFileId===t.DocumentFileId),printed=cents(inv?.TotalAmount),official=cents(t.official.totalAmount);
  return printed!==null&&official!==null&&printed!==official?{invoiceNumber:inv.InvoiceNumber,printed:money(printed),official:money(official),text:`Hóa đơn ${inv.InvoiceNumber}: tổng tiền trên chứng từ ${vnd(printed)} khác dữ liệu cơ quan thuế ${vnd(official)}.`}:null;}).filter(Boolean);
 add('R4_2',bad.length||amountMismatch.length?'FAIL':tax.length===invoices.length&&tax.length&&tax.every(t=>t.status==='VALID')?'PASS':'UNKNOWN',
  [tax.length?tax.map(t=>t.message).join(' '):'Chưa xác minh được hóa đơn mô phỏng.',...amountMismatch.map(m=>m.text)].join(' '),{source:'MOCK',results:tax,amountMismatch});
 const nameResults=[];
 for(const d of docs){const v=value(d,'PATIENT_NAME',name);if(d.DocumentTypeCode===clinicalType||v||d.DocumentTypeCode==='COST_STATEMENT'&&!costs.some(o=>value(o,'PATIENT_NAME',name)))nameResults.push(compare('PATIENT_NAME','OCR:'+d.DocumentFileId,v,'CONTRACT',p.InsuredName,name));
  const id=value(d,'IDENTITY_NUMBER');if(id)nameResults.push(compare('IDENTITY_NUMBER','OCR:'+d.DocumentFileId,id,'CONTRACT',p.IdentityNumber,key));}
 add('R4_3_NAME',nameResults.includes('MISMATCH')?'FAIL':!nameResults.length||nameResults.includes('MISSING')?'UNKNOWN':'PASS','Đối chiếu họ tên sau khi bỏ dấu tiếng Việt (Đ/đ thành D/d), không phân biệt hoa/thường và chuẩn hóa khoảng trắng. Tên phải trùng toàn bộ sau chuẩn hóa; mã định danh vẫn phải khớp. Tên người mua không thay tên bệnh nhân.');
 const {invoiceTotal,statementTotal,issue:billIssue}=billAmounts(bills,costs);
 const amounts=compare('TOTAL_AMOUNT','INVOICE',invoiceTotal,'COST_STATEMENT',statementTotal);
 add('R4_3_AMOUNT',amounts==='MISSING'?'UNKNOWN':amounts==='MATCH'?'PASS':'FAIL',billIssue||'Đối chiếu tổng tiền hóa đơn và bảng kê; dung sai 0 VND.');
 const eventDateResults=[],invoiceDateResults=[];
 for(const d of clinical){const day=(s.TreatmentType==='INPATIENT'?value(d,'ADMISSION_DATE'):value(d,'MEDICAL_DATE')||value(d,'PRESCRIPTION_DATE'));
  eventDateResults.push(compare('EVENT_DATE','DECLARED',event,'OCR:'+d.DocumentFileId,day,date));
  if(s.TreatmentType==='INPATIENT')eventDateResults.push(compare('DISCHARGE_DATE','DECLARED',date(s.DischargeDate),'OCR:'+d.DocumentFileId,value(d,'DISCHARGE_DATE'),date));
  for(const bill of bills)for(const i of bill.pages){
   const invoiceDate=value(i,'INVOICE_DATE');
   if(invoiceDate||!bill.snapshot.InvoiceDate)
    invoiceDateResults.push(compare('INVOICE_DATE','OCR:'+i.DocumentFileId,invoiceDate,'OCR:'+d.DocumentFileId,day,date,(a,b)=>a>=b));
  }
 }
 for(const d of costs){const day=value(d,'MEDICAL_DATE');if(day)eventDateResults.push(compare('EVENT_DATE','DECLARED',event,'OCR:'+d.DocumentFileId,day,date));}
 const dateOutcome=results=>results.includes('MISMATCH')?'FAIL':!results.length||results.includes('MISSING')?'UNKNOWN':'PASS';
 add('R4_3_EVENT_DATE',dateOutcome(eventDateResults),'Đối chiếu ngày khám/nhập viện khai báo với chứng từ; với nội trú, kiểm tra thêm ngày xuất viện.',{comparisons:comparisons.filter(c=>['EVENT_DATE','DISCHARGE_DATE'].includes(c.code))});
 add('R4_3_DATE',dateOutcome(invoiceDateResults),'Chỉ kiểm tra ngày hóa đơn không trước ngày khám/nhập viện đọc từ chứng từ y tế.',{comparisons:comparisons.filter(c=>c.code==='INVOICE_DATE')});
 for(const def of definitions)if(!checks.some(c=>c.code===def.RuleCode))add(def.RuleCode,'UNKNOWN','Quy tắc chưa có bộ xử lý; yêu cầu thẩm định.');
 const issues=checks.filter(c=>['FAIL','UNKNOWN','ERROR'].includes(c.outcome));
 const failure=issues.filter(c=>c.outcome==='FAIL').map(c=>({c,d:definitions.find(d=>d.RuleCode===c.code)})).filter(v=>v.d).sort((a,b)=>a.d.Priority-b.d.Priority||a.d.RuleCode.localeCompare(b.d.RuleCode));
 // Hợp đồng không hiệu lực (R1_1) hoặc ngày sự kiện ngoài thời hạn (R1_3) chỉ phụ thuộc hợp đồng và lời khai,
 // nên yêu cầu khách chụp lại chứng từ là vô ích: ưu tiên luồng từ chối (nhân viên vẫn xác nhận) trước luồng bổ sung.
 const contractFailure=failure.find(f=>['R1_1','R1_3'].includes(f.c.code)&&f.d.FailureRoute==='AUTO_REJECTED');
 const primary=contractFailure||failure[0],route=primary?.d.FailureRoute||'MANUAL_REVIEW';
 return {checks,comparisons,invoices,billIssue,route,issue:primary?.d.FailureCode||(issues.length?'REVIEW_INCOMPLETE_DATA':null),allPassed:issues.length===0};
}
module.exports={assess,value,invoice,sameInvoice,invoiceIdentity,invoiceBills,activeDocuments};
