'use strict';
// End-to-end check: real OCR output (from ocr_batch.py) -> group's rule engine -> route, vs business answer key.
const path=require('path'),fs=require('fs'),crypto=require('crypto');
const [repo,outDir]=process.argv.slice(2).map(p=>require('path').resolve(p));
const {assess}=require(path.join(repo,'backend/rule-logic.js'));
const ocr=JSON.parse(fs.readFileSync(path.join(outDir,'ocr_results.json'),'utf8'));
const allCodes=['R1_1','R1_2','R1_3','R2_1','R2_2','R2_3','R2_4','R4_0','R4_1','R4_1_OPEN','R4_2','R4_3_QUALITY','R4_3_NAME','R4_3_AMOUNT','R4_3_DATE','R4_3_EVENT_DATE','R4_0_TYPE','R4_0_FIELDS'];
const P1=['R4_0','R4_3_QUALITY','R4_0_TYPE','R4_0_FIELDS'],P2=['R1_1','R1_2','R1_3','R2_1','R2_2','R2_3','R4_1'];
const definitions=allCodes.map(c=>({RuleCode:c,FailureCode:c,FailureRoute:P1.includes(c)?'PENDING_INFO':P2.includes(c)?'AUTO_REJECTED':'MANUAL_REVIEW',Priority:P1.includes(c)?1:P2.includes(c)?2:3}));
const EXT={scan:'.png',phone_rotated:'.jpg',phone_perspective_lowlight:'.jpg',blur_unreadable:'.jpg'};
function doc(id,slot,src,cond){const o=ocr[`${src}|${cond}`];const file=path.join(outDir,`${src}_${cond}${EXT[cond]}`);
 return {DocumentFileId:id,DocumentTypeCode:slot,OriginalFileName:path.basename(file),StatusCode:o.fields.some(f=>f.value)?'SUCCEEDED':'FAILED',RawText:o.text,
  ContentHash:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
  fields:o.fields.map(f=>({FieldCode:f.code,NormalizedValue:f.value,ValueStatus:f.status,Alternatives:f.alternatives?JSON.stringify(f.alternatives):null}))};}
function tax(docs,status){return docs.filter(d=>d.DocumentTypeCode==='INVOICE').map(()=>({status,message:'Mô phỏng: '+status}));}
function base(cond){const docs=[doc(1,'INVOICE','INVOICE',cond),doc(2,'COST_STATEMENT','COST_STATEMENT',cond),doc(3,'PRESCRIPTION','PRESCRIPTION',cond)];
 return {submission:{VisitDate:'2026-10-15',DeclaredFullName:'Nguyễn Văn An',DeclaredIdentityNumber:'DEMO-ID-A001',DeclaredPolicyNumber:'HD-DEMO-001',DeclaredMemberNumber:'MB-DEMO-001-SELF',TreatmentType:'OUTPATIENT',DiagnosisText:'Viêm họng cấp'},
  policy:{PolicyId:1,MemberPolicyId:1,PolicyNumber:'HD-DEMO-001',MemberNumber:'MB-DEMO-001-SELF',InsuredName:'Nguyễn Văn An',IdentityNumber:'DEMO-ID-A001',StatusAtEvent:'ACTIVE',EffectiveDate:'2026-01-01',ExpiryDate:'2026-12-31',CoverageStart:'2026-01-01',CoverageEnd:'2026-12-31'},
  ruleset:{CommonWaitingDays:30,SpecialWaitingDays:365},definitions,
  diseases:[{DiseaseCode:'J02.9',WaitingClass:'COMMON',IsChronic:false,IsExcluded:false}],health:[],docs,duplicates:[],tax:tax(docs,'VALID')};}
const S=[
 ['S01','Hồ sơ đầy đủ, khớp','CLEAN',x=>x],
 ['S02','Thiếu đơn thuốc','PENDING_INFO',x=>{x.docs.pop();}],
 ['S03','Tải đơn thuốc vào mục hóa đơn','PENDING_INFO',(x,c)=>{x.docs[0]=doc(1,'INVOICE','PRESCRIPTION',c);x.tax=[];}],
 ['S04','Cùng một tệp cho hai mục','PENDING_INFO',(x,c)=>{x.docs[1]=doc(2,'COST_STATEMENT','INVOICE',c);}],
 ['S05','Hợp đồng tạm ngưng tại ngày khám','AUTO_REJECTED',x=>{x.policy.StatusAtEvent='SUSPENDED';}],
 ['S06','Chưa qua thời gian chờ 30 ngày','AUTO_REJECTED',x=>{x.policy.EffectiveDate=x.policy.CoverageStart='2026-09-25';}],
 ['S07','Bệnh thuộc danh mục loại trừ','AUTO_REJECTED',x=>{x.diseases[0].IsExcluded=true;}],
 ['S08','Hóa đơn đã chi trả ở hồ sơ khác','AUTO_REJECTED',x=>{x.duplicates=[{number:'BT-OLD-01',status:'PAID'}];}],
 ['S09','Ngày khám khai báo lệch chứng từ','MANUAL_REVIEW',x=>{x.submission.VisitDate='2026-10-14';}],
 ['S10','Hóa đơn đã hủy (API mô phỏng)','MANUAL_REVIEW',x=>{x.tax=tax(x.docs,'CANCELLED');}],
 ['S11','Hóa đơn đang xử lý ở hồ sơ khác','MANUAL_REVIEW',x=>{x.duplicates=[{number:'BT-OPEN-02',status:'MANUAL_REVIEW'}];}],
 ['S12','Bệnh mạn tính chưa khai báo','MANUAL_REVIEW',x=>{x.diseases[0].IsChronic=true;}]];
const conds=['scan','phone_rotated','phone_perspective_lowlight'];
const rows=[];
for(const c of conds)for(const [id,name,want,mut] of S)rows.push({id,name,cond:c,want,mut});
for(const id of ['S01','S05','S09','S12']){const s=S.find(v=>v[0]===id);rows.push({id:s[0],name:s[1],cond:'blur_unreadable',want:s[2]==='AUTO_REJECTED'?'AUTO_REJECTED':'PENDING_INFO',mut:s[3]});}
const label=r=>r.route==='MANUAL_REVIEW'&&r.allPassed?'CLEAN':r.route;
let ok=0;const out=[];const conf={};
for(const r of rows){const x=base(r.cond);r.mut(x,r.cond);const t=process.hrtime.bigint();const res=assess(x);const ms=Number(process.hrtime.bigint()-t)/1e6;
 const got=label(res);const pass=got===r.want;ok+=pass;conf[r.want]=conf[r.want]||{};conf[r.want][got]=(conf[r.want][got]||0)+1;
 const fails=res.checks.filter(c=>c.outcome!=='PASS'&&c.outcome!=='NOT_APPLICABLE').map(c=>c.code+':'+c.outcome).join(' ');
 out.push({case:r.id,cond:r.cond,name:r.name,expected:r.want,got,pass,issue:res.issue,nonPass:fails,ms:+ms.toFixed(2)});}
fs.writeFileSync(path.join(outDir,'route_eval.json'),JSON.stringify({total:rows.length,correct:ok,confusion:conf,cases:out},null,1));
for(const o of out)console.log([o.case,o.cond,o.expected,o.got,o.pass?'OK':'SAI',o.issue,o.nonPass].join(' | '));
console.log('TOTAL',ok+'/'+rows.length);console.log(JSON.stringify(conf));
