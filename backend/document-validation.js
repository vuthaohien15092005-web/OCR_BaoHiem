'use strict';
const labels={INVOICE:'Hóa đơn tài chính',COST_STATEMENT:'Bảng kê chi phí',PRESCRIPTION:'Đơn thuốc',DISCHARGE_SUMMARY:'Giấy ra viện'};
const fold=v=>String(v||'').normalize('NFD').replace(/\p{M}/gu,'').replace(/[đĐ]/g,'d').toUpperCase();
// Positive heading evidence only; an unrecognized heading is not proof of a wrong type.
function detectedTypes(text){
 const t=fold(text);
 return Object.entries({INVOICE:/^\s*HOA\s+DON\b/m,COST_STATEMENT:/^\s*BANG\s+KE\s+(?:CHI\s+PHI|VIEN\s+PHI|THANH\s+TOAN)\b/m,PRESCRIPTION:/^\s*DON\s+THUOC\b/m,DISCHARGE_SUMMARY:/^\s*GIAY\s+RA\s+VIEN\b/m}).filter(([,re])=>re.test(t)).map(([type])=>type);
}
function validateDocuments(docs,treatment,value){
 const wrong=[],missing=[];
 const required={
  INVOICE:[['SELLER_TAX_CODE','Mã số thuế bên bán'],['TEMPLATE_NUMBER','Mẫu số'],['SERIES','Ký hiệu'],['INVOICE_NUMBER','Số hóa đơn'],['INVOICE_DATE','Ngày hóa đơn'],['TOTAL_AMOUNT','Tổng tiền thanh toán']],
  COST_STATEMENT:[['PATIENT_NAME','Họ tên bệnh nhân'],[['MEDICAL_DATE','ADMISSION_DATE'],'Ngày khám/đợt điều trị'],['TOTAL_AMOUNT','Tổng chi phí']],
  PRESCRIPTION:[['PATIENT_NAME','Họ tên bệnh nhân'],[['MEDICAL_DATE','PRESCRIPTION_DATE'],'Ngày khám/ngày kê đơn'],[['DIAGNOSIS_TEXT','ICD10_CODE'],'Chẩn đoán hoặc mã ICD-10']],
  DISCHARGE_SUMMARY:[['PATIENT_NAME','Họ tên bệnh nhân'],['ADMISSION_DATE','Ngày nhập viện'],['DISCHARGE_DATE','Ngày xuất viện'],[['DIAGNOSIS_TEXT','ICD10_CODE'],'Chẩn đoán hoặc mã ICD-10']]
 };
 const types=['INVOICE','COST_STATEMENT',treatment==='INPATIENT'?'DISCHARGE_SUMMARY':'PRESCRIPTION'];
 const invalid=new Set();
 for(const d of docs){
  const detected=detectedTypes(d.RawText),duplicates=docs.filter(o=>o.DocumentTypeCode!==d.DocumentTypeCode&&d.ContentHash&&o.ContentHash===d.ContentHash);
  const wrongHeading=detected.length&&!detected.includes(d.DocumentTypeCode);
  if(wrongHeading||duplicates.length&&!detected.includes(d.DocumentTypeCode)){
   invalid.add(d.DocumentFileId);
   wrong.push({documentId:d.DocumentFileId,type:d.DocumentTypeCode,file:d.OriginalFileName||String(d.DocumentFileId),reason:wrongHeading?'Nội dung nhận diện là '+detected.map(t=>labels[t]).join(', ')+', không phù hợp mục '+labels[d.DocumentTypeCode]+'.':'Tệp có cùng nội dung với tệp ở loại chứng từ khác.'});
  }
 }
 for(const type of types){
  const group=docs.filter(d=>d.DocumentTypeCode===type&&!invalid.has(d.DocumentFileId));
  // Missing/wrong documents have their own rules; do not invent field errors for them.
  if(!group.length)continue;
  const absent=required[type].filter(([codes])=>!group.some(d=>(Array.isArray(codes)?codes:[codes]).some(code=>value(d,code)!=null))).map(([,label])=>label);
  if(absent.length)missing.push({type,files:group.map(d=>d.OriginalFileName||String(d.DocumentFileId)),fields:absent});
 }
 const describeWrong=wrong.map(i=>labels[i.type]+' ['+i.file+']: '+i.reason).join('\n');
 const describeMissing=missing.map(i=>labels[i.type]+' ['+i.files.join(', ')+']: thiếu/chưa đọc được '+i.fields.join(', ')+'. Vui lòng gửi chứng từ đầy đủ, rõ nội dung.').join('\n');
 return {wrong,missing,describeWrong,describeMissing};
}
module.exports={validateDocuments,detectedTypes};
