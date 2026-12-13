'use strict';
const {validateDocuments}=require('./document-validation');
// Pure business decisions. Engine confidence never participates in a rule.
const date=v=>v?String(v).slice(0,10):null;
const name=v=>String(v??'').normalize('NFD').replace(/\p{M}/gu,'').replace(/[đĐ]/g,'d').trim().replace(/\s+/g,' ').toUpperCase();
const key=v=>String(v??'').normalize('NFC').trim().toUpperCase();
const days=(a,b)=>(Date.parse(date(a))-Date.parse(date(b)))/86400000;
const codes={TemplateNumber:'TEMPLATE_NUMBER',Series:'SERIES',InvoiceNumber:'INVOICE_NUMBER',SellerTaxCode:'SELLER_TAX_CODE',InvoiceDate:'INVOICE_DATE',SellerName:'SELLER_NAME',PatientName:'PATIENT_NAME',TotalAmount:'TOTAL_AMOUNT',LookupCode:'LOOKUP_CODE'};
function value(doc,code,canonical=v=>v){if((doc.fields||[]).some(f=>{if(f.FieldCode!==code)return false;try{return new Set(JSON.parse(f.Alternatives||'[]').map(canonical)).size>1;}catch{return false;}}))return null;const a=[...new Set((doc.fields||[]).filter(f=>f.FieldCode===code&&f.ValueStatus!=='INVALID'&&f.NormalizedValue!=null&&String(f.NormalizedValue).trim()).map(f=>String(f.NormalizedValue).normalize('NFC').trim()))];return a.length&&new Set(a.map(canonical)).size===1?a[0]:null;}
function invoice(doc){const limits={TemplateNumber:40,Series:40,InvoiceNumber:60,SellerTaxCode:30,LookupCode:150};return {DocumentFileId:doc.DocumentFileId,...Object.fromEntries(Object.entries(codes).map(([k,c])=>{const v=value(doc,c);return [k,limits[k]&&v?.length>limits[k]?null:v];}))};}
function sameInvoice(a,b){return ['TemplateNumber','Series','InvoiceNumber','SellerTaxCode'].every(k=>key(a[k])&&key(a[k])===key(b[k]));}
function assess(input){
 const {submission:s,policy:p,ruleset:r,docs,health=[],diseases=[],definitions}=input;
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
 const unreadable=docs.filter(d=>d.StatusCode!=='SUCCEEDED'||!(d.fields||[]).some(f=>f.NormalizedValue));
 add('R4_3_QUALITY',unreadable.length?'FAIL':'PASS',unreadable.length?'Không đọc được dữ liệu từ một số chứng từ; cần gửi lại bản rõ nội dung.':'Đã đọc được dữ liệu chứng từ. Điểm OCR không dùng để phân luồng.',{files:unreadable.map(d=>d.DocumentFileId)});
 const documentValidation=validateDocuments(docs,s.TreatmentType,value);
 add('R4_0_TYPE',documentValidation.wrong.length?'FAIL':'PASS',documentValidation.describeWrong||'Không phát hiện chứng từ sai loại hoặc cùng nội dung giữa các loại.',{issues:documentValidation.wrong});
 add('R4_0_FIELDS',documentValidation.missing.length?'FAIL':'PASS',documentValidation.describeMissing||'Đã đọc được các trường thiết yếu theo loại chứng từ.',{issues:documentValidation.missing});
 const invoices=inv.map(invoice),matches=input.duplicates||[];
 const paid=matches.filter(m=>m.status==='PAID'),open=matches.filter(m=>!['PAID','REJECTED','DRAFT'].includes(m.status));
 const complete=invoices.length&&invoices.every(i=>['TemplateNumber','Series','InvoiceNumber','SellerTaxCode'].every(k=>i[k]));
 add('R4_1',paid.length?'FAIL':complete?'PASS':'UNKNOWN',paid.length?'Hóa đơn trùng với hồ sơ đã chi trả: '+paid.map(m=>m.number).join(', '):complete?'Không trùng hóa đơn của hồ sơ đã chi trả.':'Thiếu bộ bốn khóa hóa đơn; chưa thể kiểm tra trùng.',{matches:paid});
 add('R4_1_OPEN',open.length?'FAIL':complete?'PASS':'UNKNOWN',open.length?'Hóa đơn đang được xử lý tại hồ sơ khác: '+open.map(m=>m.number).join(', ')+'. Cần nhân viên kiểm tra.':complete?'Không trùng với hồ sơ khác đang xử lý.':'Chưa đủ khóa để kiểm tra trùng hồ sơ đang xử lý.',{matches:open});
 const tax=input.tax||[],bad=tax.filter(t=>['CANCELLED','REPLACED','NOT_FOUND'].includes(t.status));
 add('R4_2',bad.length?'FAIL':tax.length===inv.length&&tax.length&&tax.every(t=>t.status==='VALID')?'PASS':'UNKNOWN',tax.length?tax.map(t=>t.message).join(' '):'Chưa xác minh được hóa đơn mô phỏng.',{source:'MOCK',results:tax});
 const nameResults=[];
 for(const d of docs){const v=value(d,'PATIENT_NAME',name);if(d.DocumentTypeCode!=='INVOICE'||v)nameResults.push(compare('PATIENT_NAME','OCR:'+d.DocumentFileId,v,'CONTRACT',p.InsuredName,name));
  const id=value(d,'IDENTITY_NUMBER');if(id)nameResults.push(compare('IDENTITY_NUMBER','OCR:'+d.DocumentFileId,id,'CONTRACT',p.IdentityNumber,key));}
 add('R4_3_NAME',nameResults.includes('MISMATCH')?'FAIL':!nameResults.length||nameResults.includes('MISSING')?'UNKNOWN':'PASS','Đối chiếu họ tên sau khi bỏ dấu tiếng Việt (Đ/đ thành D/d), không phân biệt hoa/thường và chuẩn hóa khoảng trắng. Tên phải trùng toàn bộ sau chuẩn hóa; mã định danh vẫn phải khớp. Tên người mua không thay tên bệnh nhân.');
 function total(a){const vals=a.map(d=>value(d,'TOTAL_AMOUNT'));return !vals.length||vals.some(v=>v==null||!/^\d+(\.\d{1,2})?$/.test(v))?null:(()=>{const sum=vals.reduce((sum,v)=>sum+BigInt(v.split('.')[0])*100n+BigInt((v.split('.')[1]||'').padEnd(2,'0')),0n);return (sum/100n).toString()+'.'+(sum%100n).toString().padStart(2,'0');})();}
 const amounts=compare('TOTAL_AMOUNT','INVOICE',total(inv),'COST_STATEMENT',total(costs));
 add('R4_3_AMOUNT',amounts==='MISSING'?'UNKNOWN':amounts==='MATCH'?'PASS':'FAIL','Đối chiếu tổng tiền hóa đơn và bảng kê; dung sai 0 VND. Tính toán theo số nguyên đơn vị 1/100 VND để tránh sai số số thực.');
 const eventDateResults=[],invoiceDateResults=[];
 for(const d of clinical){const day=(s.TreatmentType==='INPATIENT'?value(d,'ADMISSION_DATE'):value(d,'MEDICAL_DATE')||value(d,'PRESCRIPTION_DATE'));
  eventDateResults.push(compare('EVENT_DATE','DECLARED',event,'OCR:'+d.DocumentFileId,day,date));
  if(s.TreatmentType==='INPATIENT')eventDateResults.push(compare('DISCHARGE_DATE','DECLARED',date(s.DischargeDate),'OCR:'+d.DocumentFileId,value(d,'DISCHARGE_DATE'),date));
  for(const i of inv)invoiceDateResults.push(compare('INVOICE_DATE','OCR:'+i.DocumentFileId,value(i,'INVOICE_DATE'),'OCR:'+d.DocumentFileId,day,date,(a,b)=>a>=b));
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
 return {checks,comparisons,invoices,route,issue:primary?.d.FailureCode||(issues.length?'REVIEW_INCOMPLETE_DATA':null),allPassed:issues.length===0};
}
module.exports={assess,value,invoice,sameInvoice};
