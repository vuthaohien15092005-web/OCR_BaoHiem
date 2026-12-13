'use strict';
// Kiểm thử dịch vụ cảnh báo trục lợi + bảng điều hành với CSDL giả lập (không cần SQL Server).
const path=require('node:path');
const dbPath=path.join(__dirname,'db.js');
const rows=[];
const day=n=>new Date(Date.UTC(2026,0,1)+n*86400000).toISOString().slice(0,10);
for(let i=0;i<60;i++)rows.push({ClaimId:i+1,ClaimNumber:'CLM-T-'+String(i+1).padStart(3,'0'),WorkflowStatus:i%3?'MANUAL_REVIEW':'PAID',SubmittedAt:day(i*5),
 MemberKey:String(100+i),DeclaredFullName:'Người '+i,BankKey:'VCB:'+(9000+i),HospitalName:'BV '+(i%4),EventDate:day(i*5),CoverageStart:'2025-01-01',ClaimAmount:700000+(i*37717)%600000,TreatmentType:'OUTPATIENT',WaitingClass:'COMMON'});
// Một tài khoản nhận tiền cho 3 người khác nhau
['RING1','RING2','RING3'].forEach((k,j)=>rows.push({ClaimId:100+j,ClaimNumber:'CLM-T-'+k,WorkflowStatus:'MANUAL_REVIEW',SubmittedAt:day(280+j*3),MemberKey:'R'+j,DeclaredFullName:'Ring '+j,
 BankKey:'VCB:RING',HospitalName:'BV 1',EventDate:day(280+j*3),CoverageStart:'2025-01-01',ClaimAmount:900000,TreatmentType:'OUTPATIENT',WaitingClass:'COMMON'}));
// Khai khống số tiền
rows.push({ClaimId:200,ClaimNumber:'CLM-T-BIG',WorkflowStatus:'MANUAL_REVIEW',SubmittedAt:day(290),MemberKey:'B1',DeclaredFullName:'Big',BankKey:'VCB:BIG',HospitalName:'BV 2',
 EventDate:day(290),CoverageStart:'2025-01-01',ClaimAmount:28000000,TreatmentType:'OUTPATIENT',WaitingClass:'COMMON'});
rows.push({ClaimId:300,ClaimNumber:'CLM-T-QR',WorkflowStatus:'MANUAL_REVIEW',SubmittedAt:day(295),MemberKey:'Q1',DeclaredFullName:'Qr',BankKey:'VCB:QR',HospitalName:'BV 3',
 EventDate:day(295),CoverageStart:'2025-01-01',ClaimAmount:900000,TreatmentType:'OUTPATIENT',WaitingClass:'COMMON',QrMismatch:JSON.stringify([{code:'TOTAL_AMOUNT',label:'Tổng tiền',printed:'2500000',qr:'2100000'}])});
let calls=0;
require.cache[dbPath]={id:dbPath,filename:dbPath,loaded:true,exports:{query:async sql=>{calls++;
 if(/FROM ins\.Claim c\s+CROSS APPLY\(SELECT TOP\(1\) \* FROM ins\.ClaimSubmission/.test(sql))return [rows];
 return [[{WorkflowStatus:'MANUAL_REVIEW',Claims:44,Amount:5e7},{WorkflowStatus:'PAID',Claims:20,Amount:2e7}],[{AutoRoute:'MANUAL_REVIEW',Claims:40},{AutoRoute:'PENDING_INFO',Claims:4}],[{Supplemented:6}],
  [{Runs:180,AvgSeconds:3.2,AvgConfidence:88.4,AiDocs:120,AiWords:410}],[{PaidClaims:20,PaidAmount:1.8e7}],[{Day:'2026-12-01',Claims:3}]];}}};
const fraud=require('./fraud');
let pass=0,total=0;const check=(ok,name)=>{total++;if(ok)pass++;console.log((ok?'PASS ':'FAIL ')+name);};
(async()=>{
 const staffUser={id:1,role:'STAFF'},customer={id:2,role:'CUSTOMER'};
 try{await fraud.forClaim(customer,'CLM-T-RING3');check(false,'khách hàng bị chặn');}catch(e){check(e.status===403||/nhân viên/.test(e.message),'khách hàng không xem được cảnh báo trục lợi');}
 const ring=await fraud.forClaim(staffUser,'CLM-T-RING3');
 check(ring.signals.some(s=>s.code==='F1_SHARED_ACCOUNT'),'hồ sơ thứ 3 dùng chung tài khoản → F1');
 const big=await fraud.forClaim(staffUser,'CLM-T-BIG');
 check(big.anomaly&&big.anomaly.anomalous,'hồ sơ 28 triệu bị học máy đánh dấu bất thường (điểm '+big.anomaly?.score+')');
 check(big.signals.length===0,'hồ sơ khai khống không vi phạm luật nào → chỉ học máy phát hiện');
 const normal=await fraud.forClaim(staffUser,'CLM-T-010');
 check(!normal.signals.length&&!normal.anomaly.anomalous,'hồ sơ bình thường không bị cảnh báo');
 const none=await fraud.forClaim(staffUser,'CLM-T-404');
 check(none.available===false,'hồ sơ không có trong danh mục trả về available=false');
 const before=calls;await fraud.forClaim(staffUser,'CLM-T-001');
 check(calls===before,'danh mục được cache, không truy vấn lại trong 30 giây');
 const qr=await fraud.forClaim(staffUser,'CLM-T-QR');
 check(qr.signals.some(s=>s.code==='F5_QR_MISMATCH'),'hóa đơn có chữ in khác mã QR → F5');
 const d=await fraud.dashboard(staffUser);
 check(d.totals.claims===64&&d.supplementRate===9.4,'bảng điều hành tổng hợp đúng số hồ sơ và tỷ lệ bổ sung');
 check(d.fraud.flagged.some(r=>r.claimNumber==='CLM-T-BIG'&&r.anomalous)&&d.fraud.flagged.some(r=>r.codes.includes('F1_SHARED_ACCOUNT')),'danh sách cần chú ý có cả hồ sơ luật và hồ sơ học máy');
 check(d.ocr.aiWords===410,'chỉ số AI OCR được đưa lên bảng điều hành');
 console.log(`PASS: ${pass}/${total} kiểm thử dịch vụ trục lợi & bảng điều hành`);process.exitCode=pass===total?0:1;
})();
