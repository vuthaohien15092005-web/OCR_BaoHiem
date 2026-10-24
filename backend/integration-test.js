// Creates isolated test claims in the configured DB, then removes only those test records.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const {query}=require('./db');
const base='http://127.0.0.1:'+(process.env.PORT||4173),origin={Origin:base};
const files=[],numbers=[],sessions=[];let checks=0;
function check(v,msg){assert.ok(v,msg);checks++;}
async function json(url,data,cookie){const r=await fetch(base+url,{method:'POST',headers:{...origin,'Content-Type':'application/json',Cookie:cookie||''},body:JSON.stringify(data)});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
async function run(){
 const lines=(await fs.readFile(path.join(__dirname,'../.local-accounts.txt'),'utf8')).trim().split(/\r?\n/);
 const password=user=>lines.find(l=>l.startsWith(user+' : '))?.split(' : ')[1];
 let r=await fetch(base+'/api/bootstrap');check(r.status===401,'anonymous blocked');
 r=await json('/api/login',{username:'demo.customer.a',password:'wrong-password'});check(r.status===401,'incorrect password blocked');
 r=await json('/api/login',{username:'demo.customer.a',password:password('demo.customer.a')});check(r.status===200,'customer A login');const a=r.cookie;sessions.push(a);
 const aData=await(await fetch(base+'/api/bootstrap',{headers:{Cookie:a}})).json();check(aData.policies.length===7,'A policies loaded from DB');
 r=await json('/api/login',{username:'demo.customer.b',password:password('demo.customer.b')});check(r.status===200,'customer B login');const b=r.cookie;sessions.push(b);
 const bData=await(await fetch(base+'/api/bootstrap',{headers:{Cookie:b}})).json();check(bData.policies.length===1&&bData.policies[0].id==='HD-DEMO-008','B policy isolation');
 const names=['01_hoa-don.png','02_bang-ke.png','03_don-thuoc.png'],categories=['INVOICE','COST_STATEMENT','PRESCRIPTION'];
 for(let i=0;i<3;i++){
  const buffer=await fs.readFile(path.join(__dirname,'../test-data/chung-tu-ngoai-tru',names[i]));
  const res=await fetch(base+'/api/uploads?category='+categories[i],{method:'POST',headers:{...origin,Cookie:a,'X-File-Name':encodeURIComponent(names[i]),'Content-Type':'application/octet-stream'},body:buffer});
  const data=await res.json();check(res.status===201,'upload '+categories[i]+': '+JSON.stringify(data));files.push(data.id);
 }
 r=await fetch(base+'/api/files/'+files[0],{headers:{Cookie:b}});check(r.status===404,'B cannot read A upload');
 r=await fetch(base+'/api/uploads?category=INVOICE',{method:'POST',headers:{...origin,Cookie:a,'X-File-Name':'fake.png'},body:'not an image'});check(r.status===400,'invalid file signature rejected');
 const form={policy:'HD-DEMO-001',member:'MB-DEMO-001-SELF',treatment:'OUTPATIENT',visitDate:'2026-10-15',hospital:'CƠ SỞ KIỂM THỬ TỰ ĐỘNG',province:'Hà Nội',diagnosis:'Kiểm thử tích hợp J02.9',payee:'Nguyễn Văn An',bank:'Ngân hàng mô phỏng',bankAccount:'001234567890'};
 const payload={form,fileIds:[...files],requestId:crypto.randomUUID()};

 const duplicateBuffer=await fs.readFile(path.join(__dirname,'../test-data/chung-tu-ngoai-tru',names[0]));
 const duplicateResponse=await fetch(base+'/api/uploads?category=COST_STATEMENT',{method:'POST',headers:{...origin,Cookie:a,'X-File-Name':'renamed-invoice.png','Content-Type':'application/octet-stream'},body:duplicateBuffer});
 const duplicateUpload=await duplicateResponse.json();check(duplicateResponse.status===201,'renamed duplicate uploaded for server validation');files.push(duplicateUpload.id);
 const duplicateSubmit=await json('/api/claims',{...payload,fileIds:[files[0],duplicateUpload.id,files[2]],requestId:crypto.randomUUID()},a);
 check(duplicateSubmit.status===409&&duplicateSubmit.body.error.includes('Cùng một tệp'),'Server blocks same bytes across document categories even renamed');
 r=await json('/api/claims',payload,b);check(r.status===409,'B cannot use A policy/files');
 r=await json('/api/claims',{...payload,requestId:crypto.randomUUID(),form:{...form,visitDate:'2026-02-30'}},a);check(r.status===400,'invalid calendar date blocked');
 r=await json('/api/claims',{...payload,requestId:crypto.randomUUID(),form:{...form,treatment:'INPATIENT',admissionDate:'2026-10-14',dischargeDate:'2026-10-15'}},a);check(r.status===409,'missing discharge summary blocked');
 r=await fetch(base+'/api/claims',{method:'POST',headers:{Origin:'https://foreign.example',Cookie:a,'Content-Type':'application/json'},body:JSON.stringify(payload)});check(r.status===403,'cross-origin mutation blocked');
 r=await json('/api/claims',payload,a);check(r.status===201,'submit claim: '+JSON.stringify(r.body));const number=r.body.claim.id;numbers.push(number);
 check(r.body.claim.amount===null,'no fabricated requested amount');
 const repeat=await json('/api/claims',payload,a);check(repeat.status===201&&repeat.body.claim.id===number,'idempotent retry');
 const [[saved]]=await query(`SELECT COUNT(*) cnt,MAX(s.BankAccountNumber) account FROM ins.Claim c JOIN ins.ClaimSubmission s ON s.ClaimId=c.ClaimId WHERE c.ClaimNumber=@number`,{number});
 check(saved.cnt===1&&saved.account==='001234567890','SQL stored submission and leading zero');
 const bClaims=await(await fetch(base+'/api/claims',{headers:{Cookie:b}})).json();check(!bClaims.claims.some(c=>c.id===number),'B cannot list A claim');
 r=await json('/api/claims',{...payload,requestId:crypto.randomUUID(),existingId:number,version:1},a);check(r.status===409,'cannot supplement submitted claim');
 r=await json('/api/login',{username:'demo.staff',password:password('demo.staff')});check(r.status===200,'staff login');const staffCookie=r.cookie;sessions.push(staffCookie);
 const staffData=await(await fetch(base+'/api/bootstrap',{headers:{Cookie:staffCookie}})).json();check(staffData.claims.some(c=>c.id===number),'staff can read submitted SQL claim');
 r=await fetch(base+'/api/files/'+files[0],{headers:{Cookie:staffCookie}});check(r.status===200,'staff can read attached original');
 const aClaims=await(await fetch(base+'/api/claims',{headers:{Cookie:a}})).json();check(aClaims.claims.some(c=>c.id===number),'history reloads from SQL');
 r=await fetch(base+'/api/staff/claims/'+number,{headers:{Cookie:a}});check(r.status===403,'customer cannot read staff-only details');
 const staffDetail=await(await fetch(base+'/api/staff/claims/'+number,{headers:{Cookie:staffCookie}})).json();
 check(staffDetail.policy.PolicyNumber==='HD-DEMO-001'&&staffDetail.events.length>=1,'staff detail reads policy and audit from SQL');
 const supplement={version:1,requestId:crypto.randomUUID(),note:'Vui lòng chụp lại hóa đơn đủ bốn góc để kiểm thử luồng bổ sung.',items:[{category:'INVOICE',issue:'CROPPED'}]};
 r=await json('/api/staff/claims/'+number+'/supplement',supplement,a);check(r.status===403,'customer cannot issue supplement request');
 r=await json('/api/staff/claims/'+number+'/supplement',{...supplement,items:[]},staffCookie);check(r.status===400,'supplement requires document selection');
 r=await json('/api/staff/claims/'+number+'/supplement',{...supplement,version:99},staffCookie);check(r.status===409,'stale staff action rejected');
 r=await json('/api/staff/claims/'+number+'/supplement',{...supplement,items:[{category:'DISCHARGE_SUMMARY',issue:'MISSING'}]},staffCookie);check(r.status===409,'outpatient cannot request inpatient-only document');
 r=await json('/api/staff/claims/'+number+'/supplement',supplement,staffCookie);check(r.status===200,'staff sends real supplement request: '+JSON.stringify(r.body));
 r=await json('/api/staff/claims/'+number+'/supplement',supplement,staffCookie);check(r.status===200,'staff request retry is idempotent');
 const customerAfter=await(await fetch(base+'/api/claims',{headers:{Cookie:a}})).json(),updated=customerAfter.claims.find(c=>c.id===number);
 check(updated.workflowStatus==='PENDING_INFO'&&updated.decision.note.includes(supplement.note)&&updated.notifications.length===1,'customer sees supplement status and notification');
 const docReview=await(await fetch(base+'/api/staff/claims/'+number,{headers:{Cookie:staffCookie}})).json();
 const [[manualReview]]=await query(`SELECT TOP(1) e.InputSnapshotJson,(SELECT COUNT(*) FROM ins.EvaluationResult r WHERE r.EvaluationRunId=e.EvaluationRunId) Checks FROM ins.StaffDecision d JOIN ins.Claim c ON c.ClaimId=d.ClaimId JOIN ins.EvaluationRun e ON e.EvaluationRunId=d.EvaluationRunId WHERE c.ClaimNumber=@number AND d.ActionCode='REQUEST_INFO' ORDER BY d.StaffDecisionId DESC`,{number});
 check(docReview.supplementItems.length===1&&JSON.parse(manualReview.InputSnapshotJson).automatedRulesExecuted===false&&manualReview.Checks===0,'manual staff decision retains its own evaluation independently of subsequent automatic OCR');
 const [[requestCount]]=await query('SELECT COUNT(*) cnt FROM ins.SupplementRequest r JOIN ins.Claim c ON c.ClaimId=r.ClaimId WHERE c.ClaimNumber=@number',{number});
 check(requestCount.cnt===1,'one supplement request despite retry');
 const replacement={...supplement,requestId:crypto.randomUUID(),note:'Hướng dẫn bổ sung mới cho hồ sơ đang chờ khách hàng.'};
 r=await json('/api/staff/claims/'+number+'/supplement',replacement,staffCookie);check(r.status===200,'staff can request information while already pending');
 r=await json('/api/staff/claims/'+number+'/supplement',replacement,staffCookie);check(r.status===200,'replacement request retry idempotent');
 const [[requestStates]]=await query("SELECT SUM(CASE WHEN r.StatusCode='OPEN' THEN 1 ELSE 0 END) OpenCount,SUM(CASE WHEN r.StatusCode='CANCELLED' THEN 1 ELSE 0 END) CancelledCount FROM ins.SupplementRequest r JOIN ins.Claim c ON c.ClaimId=r.ClaimId WHERE c.ClaimNumber=@number",{number});
 check(requestStates.OpenCount===1&&requestStates.CancelledCount===1,'replacement keeps exactly one open request and preserves old request');
 const replacementCustomer=await(await fetch(base+'/api/claims',{headers:{Cookie:a}})).json();
 check(replacementCustomer.claims.find(c=>c.id===number).decision.note.includes(replacement.note),'customer sees newest instructions');
 r=await json('/api/claims',{...payload,requestId:crypto.randomUUID(),existingId:number,version:1},a);check(r.status===409,'unchanged supplement rejected');
 r=await json('/api/claims',{...payload,requestId:crypto.randomUUID(),existingId:number,version:99,form:{...form,diagnosis:'Thông tin bổ sung'}},a);check(r.status===409,'stale supplement version rejected');
 r=await json('/api/claims',{...payload,requestId:crypto.randomUUID(),existingId:number,version:1,form:{...form,diagnosis:'Thông tin bổ sung'}},a);
 check(r.status===201&&r.body.claim.version===2&&r.body.claim.portalFiles.length===3,'supplement creates version 2 and reuses files');
 const [[history]]=await query('SELECT COUNT(*) cnt FROM ins.ClaimSubmission s JOIN ins.Claim c ON c.ClaimId=s.ClaimId WHERE c.ClaimNumber=@number',{number});
 check(history.cnt===2,'immutable submission history');
 const [[responded]]=await query("SELECT StatusCode FROM ins.SupplementRequest r JOIN ins.Claim c ON c.ClaimId=r.ClaimId WHERE c.ClaimNumber=@number AND r.StatusCode='RESPONDED'",{number});
 check(responded.StatusCode==='RESPONDED','customer supplement closes open request');
 await json('/api/logout',{},a);r=await fetch(base+'/api/me',{headers:{Cookie:a}});check(r.status===401,'logout revokes server session');
 console.log('PASS: '+checks+' integration checks (SQL, login, ownership, files, submission, retry, logout).');
}
async function cleanup(){
 for(const number of numbers){
  for(let n=0;n<90;n++){
   const [[state]]=await query("SELECT COUNT(*) cnt FROM ins.OcrJob j JOIN ins.Claim c ON c.ClaimId=j.ClaimId WHERE c.ClaimNumber=@number AND j.StatusCode IN('QUEUED','RUNNING')",{number});
   if(!state.cnt)break;await new Promise(r=>setTimeout(r,1000));
  }
 }
 for(const number of numbers)await query(`SET XACT_ABORT ON; BEGIN TRANSACTION;
 DECLARE @id bigint=(SELECT ClaimId FROM ins.Claim WHERE ClaimNumber=@number);
 DELETE ins.ClaimEvent WHERE ClaimId=@id;
 DELETE ins.NotificationOutbox WHERE ClaimId=@id;
 DELETE i FROM ins.SupplementItem i JOIN ins.SupplementRequest r ON r.SupplementRequestId=i.SupplementRequestId WHERE r.ClaimId=@id;
 DELETE ins.SupplementRequest WHERE ClaimId=@id;
 DELETE ins.StaffDecision WHERE ClaimId=@id;

 DELETE dm FROM ins.DuplicateMatch dm WHERE dm.InvoiceSnapshotId IN(SELECT InvoiceSnapshotId FROM ins.InvoiceSnapshot WHERE ClaimId=@id) OR dm.MatchedInvoiceSnapshotId IN(SELECT InvoiceSnapshotId FROM ins.InvoiceSnapshot WHERE ClaimId=@id);
 DELETE tv FROM ins.TaxVerification tv JOIN ins.InvoiceSnapshot iv ON iv.InvoiceSnapshotId=tv.InvoiceSnapshotId WHERE iv.ClaimId=@id;
 DELETE ins.InvoiceSnapshot WHERE ClaimId=@id;
 DELETE ins.ComparisonResult WHERE EvaluationRunId IN(SELECT EvaluationRunId FROM ins.EvaluationRun WHERE ClaimId=@id);
 DELETE ins.EvaluationResult WHERE EvaluationRunId IN(SELECT EvaluationRunId FROM ins.EvaluationRun WHERE ClaimId=@id);
 DELETE ins.EvaluationDocument WHERE ClaimId=@id;
 DELETE ins.EvaluationRun WHERE ClaimId=@id;
 DELETE ef FROM ins.ExtractedField ef JOIN ins.ExtractionRun er ON er.ExtractionRunId=ef.ExtractionRunId WHERE er.ClaimId=@id;
 DELETE li FROM ins.ExtractedLineItem li JOIN ins.ExtractionRun er ON er.ExtractionRunId=li.ExtractionRunId WHERE er.ClaimId=@id;
 DELETE ins.ExtractionRun WHERE ClaimId=@id;
 DELETE ins.OcrJob WHERE ClaimId=@id;
 DELETE ins.SubmissionDocument WHERE ClaimId=@id;
 DELETE ins.PortalUpload WHERE DocumentFileId IN(SELECT DocumentFileId FROM ins.DocumentFile WHERE ClaimId=@id);
 DELETE ins.DocumentFile WHERE ClaimId=@id; DELETE ins.ClaimSubmission WHERE ClaimId=@id; DELETE ins.Claim WHERE ClaimId=@id; COMMIT;`,{number});
 for(const id of files){
  await query('DELETE ins.PortalUpload WHERE UploadId=@id AND DocumentFileId IS NULL',{id});
  await fs.unlink(path.join(__dirname,'../data/uploads',id+'.png')).catch(()=>{});
 }
 for(const cookie of sessions)await json('/api/logout',{},cookie).catch(()=>{});
}
run().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(cleanup);
