'use strict';
const assert=require('node:assert/strict');
const {assess,sameInvoice}=require('./rule-logic');
let count=0;
const check=(ok,label)=>{assert.ok(ok,label);count++;};
const allCodes=['R1_1','R1_2','R1_3','R2_1','R2_2','R2_3','R2_4','R4_0','R4_1','R4_1_OPEN','R4_2','R4_3_QUALITY','R4_3_NAME','R4_3_AMOUNT','R4_3_DATE','R4_3_EVENT_DATE','R4_0_TYPE','R4_0_FIELDS'];
function fixture(){
 const field=(FieldCode,NormalizedValue)=>({FieldCode,NormalizedValue,ValueStatus:'LOW_CONFIDENCE',ConfidenceScore:1});
 const doc=(id,type,values)=>({DocumentFileId:id,DocumentTypeCode:type,StatusCode:'SUCCEEDED',fields:Object.entries(values).map(([k,v])=>field(k,v))});
 return {submission:{VisitDate:'2026-10-15',DeclaredFullName:'Nguyễn Văn An',DeclaredIdentityNumber:'00001',DeclaredPolicyNumber:'P1',DeclaredMemberNumber:'M1',TreatmentType:'OUTPATIENT'},
 policy:{PolicyId:1,MemberPolicyId:1,PolicyNumber:'P1',MemberNumber:'M1',InsuredName:'Nguyễn Văn An',IdentityNumber:'00001',StatusAtEvent:'ACTIVE',EffectiveDate:'2025-01-01',ExpiryDate:'2027-01-01',CoverageStart:'2025-01-01',CoverageEnd:'2027-01-01'},
 ruleset:{CommonWaitingDays:30,SpecialWaitingDays:365},diseases:[{DiseaseCode:'J02.9',WaitingClass:'COMMON',IsChronic:false,IsExcluded:false},{DiseaseCode:'I10',WaitingClass:'SPECIAL',IsChronic:true,IsExcluded:false},{DiseaseCode:'Z41.1',WaitingClass:'COMMON',IsExcluded:true}],
 definitions:allCodes.map(RuleCode=>({RuleCode,FailureRoute:['R4_0','R4_3_QUALITY','R4_0_TYPE','R4_0_FIELDS'].includes(RuleCode)?'PENDING_INFO':['R1_1','R1_2','R1_3','R2_1','R2_2','R2_3','R4_1'].includes(RuleCode)?'AUTO_REJECTED':'MANUAL_REVIEW',Priority:['R4_0','R4_3_QUALITY','R4_0_TYPE','R4_0_FIELDS'].includes(RuleCode)?1:['R1_1','R1_2','R1_3','R2_1','R2_2','R2_3','R4_1'].includes(RuleCode)?2:3,FailureCode:RuleCode})),
 docs:[doc(1,'INVOICE',{PATIENT_NAME:'Nguyễn Văn An',TEMPLATE_NUMBER:'01',SERIES:'E26',INVOICE_NUMBER:'000001',SELLER_TAX_CODE:'00100',TOTAL_AMOUNT:'2500000',INVOICE_DATE:'2026-10-15'}),
 doc(2,'COST_STATEMENT',{PATIENT_NAME:'Nguyễn Văn An',TOTAL_AMOUNT:'2500000',ICD10_CODE:'J02.9',MEDICAL_DATE:'2026-10-15'}),
 doc(3,'PRESCRIPTION',{PATIENT_NAME:'Nguyễn Văn An',PRESCRIPTION_DATE:'2026-10-15',ICD10_CODE:'J02.9'})],
 tax:[{status:'VALID',message:'Mô phỏng hợp lệ'}],duplicates:[]};
}
function result(mutator){const x=fixture();mutator?.(x);return assess(x);}
function outcome(r,code){return r.checks.find(c=>c.code===code).outcome;}
function set(x,type,code,value){x.docs.find(d=>d.DocumentTypeCode===type).fields.find(f=>f.FieldCode===code).NormalizedValue=value;}
check(result().allPassed,'Low confidence alone passes all rules');
check(outcome(result(),'R2_2')==='NOT_APPLICABLE','Common disease does not apply special waiting');
check(result().route==='MANUAL_REVIEW','All passed still awaits human condition decision');
check(result(x=>x.policy.StatusAtEvent='SUSPENDED').route==='AUTO_REJECTED','Inactive at event rejects');
check(outcome(result(x=>x.policy.StatusAtEvent=null),'R1_1')==='UNKNOWN','No status history is unknown');
check(outcome(result(x=>x.policy.MemberPolicyId=2),'R1_2')==='FAIL','Member must belong to policy');
check(outcome(result(x=>x.submission.DeclaredIdentityNumber='00002'),'R1_2')==='FAIL','Identity mismatch');
check(outcome(result(x=>x.policy.CoverageEnd='2026-10-14'),'R1_3')==='FAIL','Member coverage end respected');
check(outcome(result(x=>{x.policy.EffectiveDate=x.policy.CoverageStart='2026-09-15';}),'R2_1')==='PASS','30 day boundary passes');
check(outcome(result(x=>{x.policy.EffectiveDate=x.policy.CoverageStart='2026-09-16';}),'R2_1')==='FAIL','29 days fails');
for(const [start,want] of [['2025-10-15','PASS'],['2025-10-16','FAIL']]){
 check(outcome(result(x=>{for(const d of x.docs)for(const f of d.fields)if(f.FieldCode==='ICD10_CODE')f.NormalizedValue='I10';x.policy.EffectiveDate=x.policy.CoverageStart=start;}),'R2_2')===want,'365 day special boundary '+start);
}
check(outcome(result(x=>x.diseases=[]),'R2_1')==='UNKNOWN','Unconfigured ICD does not default common');
check(outcome(result(x=>{for(const d of x.docs)for(const f of d.fields)if(f.FieldCode==='ICD10_CODE')f.NormalizedValue='Z41.1';}),'R2_3')==='FAIL','Configured exclusion');
check(outcome(result(x=>{for(const d of x.docs)for(const f of d.fields)if(f.FieldCode==='ICD10_CODE')f.NormalizedValue='I10';}),'R2_4')==='FAIL','Undeclared chronic disease warning');
check(outcome(result(x=>{for(const d of x.docs)for(const f of d.fields)if(f.FieldCode==='ICD10_CODE')f.NormalizedValue='I10';x.health=[{DiseaseCode:'I10',DeclaredOn:'2024-01-01'}];}),'R2_4')==='PASS','Prior declaration suppresses warning');
check(result(x=>x.docs.pop()).route==='PENDING_INFO','Missing required document priority');
check(result(x=>x.docs[0].StatusCode='FAILED').route==='PENDING_INFO','Unreadable document requires resubmission');
check(result(x=>x.duplicates=[{status:'PAID',number:'PAID-A'}]).route==='AUTO_REJECTED','Paid duplicate rejects');
check(result(x=>x.duplicates=[{status:'PROCESSING',number:'OPEN-A'}]).route==='MANUAL_REVIEW','Open duplicate manual review');
check(result(x=>x.duplicates=[{status:'REJECTED',number:'REJECTED-A'}]).allPassed,'Rejected claim does not block');
for(const status of ['CANCELLED','REPLACED','NOT_FOUND'])check(outcome(result(x=>x.tax=[{status,message:status}]),'R4_2')==='FAIL','Mock invalid status '+status);
for(const status of ['ERROR','UNKNOWN'])check(outcome(result(x=>x.tax=[{status,message:status}]),'R4_2')==='UNKNOWN','Unavailable mock is unknown '+status);
check(outcome(result(x=>set(x,'PRESCRIPTION','PATIENT_NAME','Nguyen Van An')),'R4_3_NAME')==='PASS','Names match without accents as configured');
check(outcome(result(x=>set(x,'PRESCRIPTION','PATIENT_NAME','  NGUYỄN  VĂN AN ')),'R4_3_NAME')==='PASS','Case whitespace normalization');
check(outcome(result(x=>set(x,'COST_STATEMENT','TOTAL_AMOUNT','2500001')),'R4_3_AMOUNT')==='FAIL','Zero tolerance amount');
check(outcome(result(x=>set(x,'INVOICE','TOTAL_AMOUNT',null)),'R4_3_AMOUNT')==='UNKNOWN','Missing total never matches');
check(outcome(result(x=>set(x,'INVOICE','INVOICE_DATE','2026-10-14')),'R4_3_DATE')==='FAIL','Invoice cannot precede treatment');
check(outcome(result(x=>x.submission.VisitDate='2026-10-14'),'R4_3_EVENT_DATE')==='FAIL','Declaration event must match documents');
check(outcome(result(x=>set(x,'PRESCRIPTION','ICD10_CODE','I10')),'R2_1')==='UNKNOWN','Conflicting ICD not resolved by confidence');
check(!sameInvoice({TemplateNumber:'01',Series:'E26',InvoiceNumber:'000001',SellerTaxCode:'00100'},{TemplateNumber:'01',Series:'E26',InvoiceNumber:'1',SellerTaxCode:'00100'}),'Leading zeros preserved');
check(!sameInvoice({TemplateNumber:'01'},{TemplateNumber:'01'}),'Missing invoice keys never match');
check(outcome(result(x=>x.docs[2].fields.find(f=>f.FieldCode==='ICD10_CODE').Alternatives=JSON.stringify(['J02.9','I10'])),'R2_1')==='UNKNOWN','Actual OCR value conflict is unknown, regardless of confidence');
check(outcome(result(x=>set(x,'PRESCRIPTION','PATIENT_NAME','Nguyễn An Văn')),'R4_3_NAME')==='FAIL','Word order must still match');
check(outcome(result(x=>set(x,'PRESCRIPTION','PATIENT_NAME','Nguyen Van Anh')),'R4_3_NAME')==='FAIL','Different base letters still fail');
check(outcome(result(x=>set(x,'PRESCRIPTION','PATIENT_NAME',null)),'R4_3_NAME')==='UNKNOWN','Missing patient name never passes');
check(outcome(result(x=>x.docs[2].fields.find(f=>f.FieldCode==='PATIENT_NAME').Alternatives=JSON.stringify(['Nguyễn Văn An','Nguyen Van An'])),'R4_3_NAME')==='PASS','Accent-only recognition alternatives match');
check(outcome(result(x=>x.docs[2].fields.find(f=>f.FieldCode==='PATIENT_NAME').Alternatives=JSON.stringify(['Nguyễn Văn An','Nguyễn Văn Anh'])),'R4_3_NAME')==='UNKNOWN','Different name alternatives remain unknown');
check(outcome(result(x=>{x.policy.InsuredName=x.submission.DeclaredFullName='Đặng Văn Đạt';for(const d of x.docs)for(const f of d.fields)if(f.FieldCode==='PATIENT_NAME')f.NormalizedValue='DANG VAN DAT';}),'R4_3_NAME')==='PASS','Vietnamese stroked D matches Latin D');
check(outcome(result(x=>x.docs[2].fields.push({FieldCode:'IDENTITY_NUMBER',NormalizedValue:'WRONG-ID',ValueStatus:'READ'})),'R4_3_NAME')==='FAIL','Identity mismatch is not excused by matching name');
check(outcome(result(x=>x.submission.VisitDate='2026-10-14'),'R4_3_DATE')==='PASS','Declaration mismatch does not fail invoice chronology');
check(outcome(result(x=>set(x,'INVOICE','INVOICE_DATE','2026-10-14')),'R4_3_EVENT_DATE')==='PASS','Early invoice does not fail declaration equality');
check(outcome(result(x=>set(x,'INVOICE','INVOICE_DATE',null)),'R4_3_DATE')==='UNKNOWN','Missing invoice date is unknown');
check(outcome(result(x=>set(x,'INVOICE','INVOICE_DATE',null)),'R4_3_EVENT_DATE')==='PASS','Missing invoice date does not affect declaration check');
check(outcome(result(x=>set(x,'PRESCRIPTION','PRESCRIPTION_DATE',null)),'R4_3_EVENT_DATE')==='UNKNOWN','Missing clinical date is unknown for declaration');
check(outcome(result(x=>set(x,'PRESCRIPTION','PRESCRIPTION_DATE',null)),'R4_3_DATE')==='UNKNOWN','Missing clinical date is unknown for invoice');
for(const [invoiceDay,declaredDay,wantInvoice,wantEvent] of [['2026-10-15','2026-10-15','PASS','PASS'],['2026-10-14','2026-10-15','FAIL','PASS'],['2026-10-15','2026-10-14','PASS','FAIL']]){
 const r=result(x=>{x.submission.TreatmentType='INPATIENT';x.submission.VisitDate=null;x.submission.AdmissionDate=declaredDay;x.submission.DischargeDate='2026-10-17';x.docs[2].DocumentTypeCode='DISCHARGE_SUMMARY';x.docs[2].fields=x.docs[2].fields.filter(f=>f.FieldCode!=='PRESCRIPTION_DATE');x.docs[2].fields.push({FieldCode:'ADMISSION_DATE',NormalizedValue:'2026-10-15'},{FieldCode:'DISCHARGE_DATE',NormalizedValue:'2026-10-17'});set(x,'INVOICE','INVOICE_DATE',invoiceDay);});
 check(outcome(r,'R4_3_DATE')===wantInvoice,'Inpatient invoice chronology '+invoiceDay+'/'+declaredDay);
 check(outcome(r,'R4_3_EVENT_DATE')===wantEvent,'Inpatient declaration equality '+invoiceDay+'/'+declaredDay);
}
check(result(x=>set(x,'INVOICE','INVOICE_NUMBER',null)).route==='PENDING_INFO','Missing essential invoice key requires supplement');
check(outcome(result(x=>set(x,'INVOICE','INVOICE_NUMBER',null)),'R4_0_FIELDS')==='FAIL','Essential fields have their own failed rule');
check(result(x=>set(x,'COST_STATEMENT','TOTAL_AMOUNT',null)).route==='PENDING_INFO','Missing cost total requires supplement');
check(result(x=>set(x,'PRESCRIPTION','PATIENT_NAME',null)).route==='PENDING_INFO','Missing clinical patient requires supplement');
check(result(x=>set(x,'PRESCRIPTION','PRESCRIPTION_DATE',null)).route==='PENDING_INFO','Missing clinical date requires supplement');
check(result(x=>x.docs[0].RawText='ĐƠN THUỐC\nPhòng khám demo').route==='PENDING_INFO','Prescription in invoice slot requires supplement even with synthetic invoice fields');
check(outcome(result(x=>x.docs[0].RawText='Số hóa đơn: 123'),'R4_0_TYPE')==='PASS','Incidental invoice reference is not heading evidence');
check(outcome(result(x=>x.docs[0].RawText='HÓA ĐƠN TÀI CHÍNH\nMẫu số'),'R4_0_TYPE')==='PASS','Correct invoice heading accepted');
check(result(x=>{x.docs[0].ContentHash=x.docs[1].ContentHash='SAME';}).route==='PENDING_INFO','Identical bytes across types rejected after OCR');
check(outcome(result(x=>{for(const d of x.docs)d.fields=d.fields.filter(f=>f.FieldCode!=='ICD10_CODE');x.docs[2].fields.push({FieldCode:'DIAGNOSIS_TEXT',NormalizedValue:'Viêm họng'});}),'R4_0_FIELDS')==='PASS','Diagnosis without ICD is not a missing document');
check(result(x=>{for(const d of x.docs)d.fields=d.fields.filter(f=>f.FieldCode!=='ICD10_CODE');x.docs[2].fields.push({FieldCode:'DIAGNOSIS_TEXT',NormalizedValue:'Viêm họng'});}).route==='MANUAL_REVIEW','Missing ICD with diagnosis remains review');
check(outcome(result(x=>set(x,'PRESCRIPTION','PATIENT_NAME','Nguyễn Văn Bình')),'R4_0_FIELDS')==='PASS','Different patient name is present, not missing');
check(result(x=>set(x,'PRESCRIPTION','PATIENT_NAME','Nguyễn Văn Bình')).route==='MANUAL_REVIEW','Conflicting data remains review');
check(result(x=>{x.submission.TreatmentType='INPATIENT';x.submission.VisitDate=null;x.submission.AdmissionDate='2026-10-15';x.submission.DischargeDate='2026-10-17';x.docs[2].DocumentTypeCode='DISCHARGE_SUMMARY';x.docs[2].fields.push({FieldCode:'ADMISSION_DATE',NormalizedValue:'2026-10-15'});}).route==='PENDING_INFO','Inpatient missing discharge date requires supplement');
check(outcome(result(x=>{x.docs[0].RawText=x.docs[2].RawText='ĐƠN THUỐC';x.docs[0].ContentHash=x.docs[2].ContentHash='SAME';}),'R4_0_TYPE')==='FAIL','Wrong slot is still detected when original prescription is present');
const {validateDocuments}=require('./document-validation');
const repeated=fixture();repeated.docs[0].RawText=repeated.docs[2].RawText='ĐƠN THUỐC';repeated.docs[0].ContentHash=repeated.docs[2].ContentHash='SAME';
check(!validateDocuments(repeated.docs,'OUTPATIENT',require('./rule-logic').value).wrong.some(d=>d.type==='PRESCRIPTION'),'Correct prescription is not blamed for being reused in another slot');
// Explicit replacement retires the old file. Pages sent alongside each other stay active.
const keptOld=type=>x=>{const old=x.docs.find(d=>d.DocumentTypeCode===type);x.docs.push({...old,DocumentFileId:9});old.Superseded=true;};
check(outcome(result(x=>x.docs.push({...x.docs[1],DocumentFileId:9})),'R4_3_AMOUNT')==='PASS','A repeated grand total counts once across pages');
check(outcome(result(keptOld('COST_STATEMENT')),'R4_3_AMOUNT')==='PASS','Superseded statement is not summed again');
check(outcome(result(keptOld('INVOICE')),'R4_3_AMOUNT')==='PASS','Superseded invoice is not summed again');
check(result(keptOld('INVOICE')).invoices.length===1,'Superseded invoice gets no invoice snapshot');
check(outcome(result(x=>{keptOld('COST_STATEMENT')(x);x.docs.find(d=>d.Superseded).StatusCode='FAILED';}),'R4_3_QUALITY')==='PASS','Unreadable replaced file no longer blocks');
// CK: API thuế trả tổng tiền gốc
const taxAmount=(total,status='VALID')=>x=>{x.tax=[{status,message:'Mô phỏng',DocumentFileId:1,official:{totalAmount:total,sellerName:null}}];};
check(outcome(result(taxAmount('2500000')),'R4_2')==='PASS','Tax total equal to printed total passes');
check(outcome(result(taxAmount('2100000')),'R4_2')==='FAIL'&&/2\.100\.000/.test(result(taxAmount('2100000')).checks.find(c=>c.code==='R4_2').details),'Printed total differs from tax authority total');
check(result(taxAmount('2100000')).route==='MANUAL_REVIEW','Tax amount mismatch goes to manual review, not rejection');
check(outcome(result(x=>{x.tax=[{status:'VALID',message:'Mô phỏng',DocumentFileId:1,official:null}];}),'R4_2')==='PASS','No tax amount keeps status-only check');
// CK: hợp đồng tạm ngưng/ngoài thời hạn → từ chối ngay cả khi ảnh chứng từ mờ (không bắt khách chụp lại vô ích)
const blurred=x=>{x.docs.forEach(d=>{d.StatusCode='FAILED';d.fields=[];});};
check(result(x=>{x.policy.StatusAtEvent='SUSPENDED';blurred(x);}).route==='AUTO_REJECTED','Suspended policy with unreadable images still routes to rejection');
check(result(x=>{x.policy.CoverageEnd='2026-10-14';blurred(x);}).route==='AUTO_REJECTED','Event outside coverage with unreadable images routes to rejection');
check(result(x=>blurred(x)).route==='PENDING_INFO','Active policy with unreadable images still asks for new photos');
console.log('PASS: '+count+' business rule checks.');
