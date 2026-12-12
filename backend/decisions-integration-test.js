'use strict';
const fs=require('node:fs/promises'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {query}=require('./db'),{evaluate}=require('./rules');
const base='http://127.0.0.1:'+(process.env.PORT||4173),prefix='DECISIONTEST-'+crypto.randomBytes(4).toString('hex'),numbers=[],cookies=[];
let staffCookie,customerCookie,count=0;
const check=(v,label)=>{assert.ok(v,label);count++;};
async function post(url,data,cookie){const r=await fetch(base+url,{method:'POST',headers:{Origin:base,'Content-Type':'application/json',Cookie:cookie||''},body:JSON.stringify(data)});return {status:r.status,body:await r.json()};}
async function login(username){
 const text=await fs.readFile('.local-accounts.txt','utf8'),password=text.split(/\r?\n/).find(l=>l.startsWith(username+' : ')).split(' : ')[1];
 const r=await fetch(base+'/api/login',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({username,password})});check(r.status===200,'login '+username);const cookie=r.headers.get('set-cookie').split(';')[0];cookies.push(cookie);return cookie;
}
async function fixture(num,status='VALID',inactive=false,run=true,icd='J02.9'){
 const number='CLM-'+prefix+'-'+numbers.length;numbers.push(number);
 const field=(FieldCode,NormalizedValue)=>({FieldCode,NormalizedValue});
 const docs=[
  {type:'INVOICE',fields:{PATIENT_NAME:'Nguyễn Văn An',TEMPLATE_NUMBER:'TEST-01',SERIES:'TEST/26E',INVOICE_NUMBER:num,SELLER_TAX_CODE:prefix,TOTAL_AMOUNT:'2500000',INVOICE_DATE:'2026-10-15'}},
  {type:'COST_STATEMENT',fields:{PATIENT_NAME:'Nguyễn Văn An',TOTAL_AMOUNT:'2500000',MEDICAL_DATE:'2026-10-15',ICD10_CODE:icd}},
  {type:'PRESCRIPTION',fields:{PATIENT_NAME:'Nguyễn Văn An',PRESCRIPTION_DATE:'2026-10-15',ICD10_CODE:icd}}
 ].map(d=>({...d,storage:crypto.randomUUID()+'.png',fields:Object.entries(d.fields).map(([k,v])=>field(k,v))}));
 await query(`SET XACT_ABORT ON;BEGIN TRANSACTION;
 IF NOT EXISTS(SELECT 1 FROM ins.MockTaxInvoice WHERE SellerTaxCode=@tax AND InvoiceNumber=@num)
  INSERT ins.MockTaxInvoice VALUES(@tax,'TEST-01','TEST/26E',@num,@taxstatus,N'Isolated decision integration fixture');
 DECLARE @uid bigint,@pid bigint,@mid bigint,@cid bigint,@sid bigint;
 SELECT @pid=p.PolicyId,@uid=p.OwnerUserId,@mid=m.PolicyMemberId FROM ins.Policy p JOIN ins.PolicyMember m ON m.PolicyId=p.PolicyId WHERE p.PolicyNumber=@policy AND m.MemberNumber=@member;
 INSERT ins.Claim(ClaimNumber,CustomerUserId,PolicyId,PolicyMemberId,WorkflowStatus,SubmittedAt) VALUES(@number,@uid,@pid,@mid,'MANUAL_REVIEW',SYSUTCDATETIME());SET @cid=SCOPE_IDENTITY();
 INSERT ins.ClaimSubmission(ClaimId,SubmissionNo,DataVersion,DeclaredPolicyNumber,DeclaredMemberNumber,DeclaredFullName,DeclaredIdentityNumber,TreatmentType,VisitDate,HospitalName,Province,DiagnosisText,PayeeName,BankCode,BankName,BankAccountNumber,SubmittedBy)
 VALUES(@cid,1,1,@policy,@member,N'Nguyễn Văn An','DEMO-ID-A001','OUTPATIENT','2026-10-15',N'Cơ sở thử nghiệm',N'Hà Nội',N'Kiểm thử quyết định','TEST','OTHER','TEST','00001',@uid);SET @sid=SCOPE_IDENTITY();
 DECLARE @type varchar(30),@storage varchar(100),@fields nvarchar(max),@doc bigint,@run bigint;
 DECLARE docs CURSOR LOCAL FAST_FORWARD FOR SELECT type,storage,fields FROM OPENJSON(@docs) WITH(type varchar(30),storage varchar(100),fields nvarchar(max) AS JSON);
 OPEN docs;FETCH NEXT FROM docs INTO @type,@storage,@fields;
 WHILE @@FETCH_STATUS=0 BEGIN
  INSERT ins.DocumentFile(ClaimId,DocumentTypeCode,OriginalFileName,StorageKey,MimeType,FileSizeBytes,Sha256,UploadedBy) VALUES(@cid,@type,@storage,@storage,'image/png',1,HASHBYTES('SHA2_256',@storage),@uid);SET @doc=SCOPE_IDENTITY();
  INSERT ins.SubmissionDocument VALUES(@sid,@doc,@cid);
  INSERT ins.ExtractionRun(ClaimId,DocumentFileId,EngineType,EngineVersion,StatusCode,RawText,CompletedAt) VALUES(@cid,@doc,'TESSERACT','decision-test','SUCCEEDED',N'Test fixture',SYSUTCDATETIME());SET @run=SCOPE_IDENTITY();
  INSERT ins.ExtractedField(ExtractionRunId,FieldCode,NormalizedValue,ValueStatus) SELECT @run,FieldCode,NormalizedValue,'READ' FROM OPENJSON(@fields) WITH(FieldCode varchar(60),NormalizedValue nvarchar(2000));
  FETCH NEXT FROM docs INTO @type,@storage,@fields;
 END;CLOSE docs;DEALLOCATE docs;COMMIT;`,{number,num,tax:prefix,taxstatus:status,docs:JSON.stringify(docs),policy:inactive?'HD-DEMO-006':'HD-DEMO-001',member:inactive?'MB-DEMO-006-SELF':'MB-DEMO-001-SELF'});
 if(run)await evaluate(number);
 return number;
}
async function payload(number,action='APPROVE_CONDITIONS'){
 const [[row]]=await query(`SELECT c.CurrentDataVersion,c.RowVer,e.EvaluationRunId FROM ins.Claim c OUTER APPLY(SELECT TOP(1) EvaluationRunId FROM ins.EvaluationRun WHERE ClaimId=c.ClaimId ORDER BY EvaluationRunId DESC)e WHERE c.ClaimNumber=@number`,{number});
 return {action,version:row.CurrentDataVersion,rowVersion:row.RowVer,evaluationId:row.EvaluationRunId,requestId:crypto.randomUUID(),reason:'Căn cứ kiểm thử quyết định trên dữ liệu mô phỏng.',customerMessage:'Thông báo kết quả kiểm thử hồ sơ mô phỏng.',acknowledgeWarnings:false};
}
const decide=(number,data,cookie=staffCookie)=>post('/api/staff/claims/'+number+'/decision',data,cookie);
async function run(){
 staffCookie=await login('demo.staff');customerCookie=await login('demo.customer.a');
 const a=await fixture('0001'),p=await payload(a);
 check((await decide(a,p,customerCookie)).status===403,'customer cannot decide');
 check((await decide(a,p,'')).status===401,'anonymous cannot decide');
 check((await decide(a,{...p,reason:''})).status===400,'reason required');
 check((await decide(a,{...p,customerMessage:''})).status===400,'customer message required');
 check((await decide(a,{...p,approvedAmount:100})).status===400,'approval is not money entry');
 check((await decide(a,{...p,version:99})).status===409,'stale data version blocked');
 check((await decide(a,{...p,rowVersion:Buffer.alloc(8).toString('base64')})).status===409,'stale row version blocked');
 check((await decide(a,{...p,evaluationId:1})).status===409,'wrong evaluation blocked');
 const approved=await decide(a,p);check(approved.status===200&&approved.body.WorkflowStatus==='PAYMENT_SETTLEMENT','approve moves to waiting settlement');
 const retry=await decide(a,p);check(retry.status===200&&retry.body.Replayed&&retry.body.StaffDecisionId===approved.body.StaffDecisionId,'exact retry idempotent');
 check((await decide(a,{...p,reason:'Different reason'})).status===409,'request reuse with changed content blocked');
 check((await decide(a,{...p,requestId:crypto.randomUUID()})).status===409,'second action cannot overwrite decision');
 const [[state],[customerDecision]]=await query(`SELECT WorkflowStatus,SettlementStage,(SELECT COUNT(*) FROM ins.StaffDecision WHERE ClaimId=c.ClaimId) Decisions,(SELECT COUNT(*) FROM ins.NotificationOutbox WHERE ClaimId=c.ClaimId) Notices,(SELECT COUNT(*) FROM ins.Settlement WHERE ClaimId=c.ClaimId) Settlements,(SELECT COUNT(*) FROM ins.PaymentAttempt WHERE ClaimId=c.ClaimId) Payments FROM ins.Claim c WHERE ClaimNumber=@a;
 SELECT CustomerMessage FROM ins.StaffDecision d JOIN ins.Claim c ON c.ClaimId=d.ClaimId WHERE c.ClaimNumber=@a;`,{a});
 check(state.SettlementStage==='WAITING_AMOUNT_ENTRY','waits amount entry');
 check(state.Decisions===1&&state.Notices===1,'one audit decision and notification');
 check(state.Settlements===0&&state.Payments===0,'approval creates no amount or payment');
 const list=await(await fetch(base+'/api/claims',{headers:{Cookie:customerCookie}})).json();
 const visible=list.claims.find(c=>c.id===a);check(visible.decision.type==='approve'&&visible.decision.note===p.customerMessage,'customer sees approval message');
 const b=await fixture('0002'),bp=await payload(b,'REJECT_MANUAL'),rejected=await decide(b,bp);
 check(rejected.status===200&&rejected.body.WorkflowStatus==='REJECTED','manual rejection persisted');
 const rejectionList=await(await fetch(base+'/api/claims',{headers:{Cookie:customerCookie}})).json();
 check(rejectionList.claims.find(c=>c.id===b).decision.type==='reject','customer sees rejection');
 const c=await fixture('0003','VALID',true),cp=await payload(c,'CONFIRM_REJECTION');
 check((await decide(c,{...cp,action:'REJECT_MANUAL'})).status===409,'automatic queue uses confirm action');
 check((await decide(c,cp)).status===200,'confirm automatic rejection');
 const d=await fixture('0004','CANCELLED'),dp=await payload(d);
 check((await decide(d,dp)).status===409,'manual warnings need explicit acknowledgement');
 check((await decide(d,{...dp,acknowledgeWarnings:true})).status===200,'reviewer can approve verified manual warnings');
 const e=await fixture('0005','VALID',true);
 await query("UPDATE ins.Claim SET WorkflowStatus='MANUAL_REVIEW' WHERE ClaimNumber=@e",{e});
 check((await decide(e,{...await payload(e),acknowledgeWarnings:true})).status===409,'hard rule failure cannot be overridden by warning checkbox');
 const f=await fixture('0006'),fp=await payload(f);
 await evaluate(f);const updated=await payload(f);updated.evaluationId=fp.evaluationId;
 check((await decide(f,updated)).status===409,'newer evaluation invalidates old decision input');
 const g=await fixture('0007'),gp=await payload(g);
 const concurrent=await Promise.all([decide(g,gp),decide(g,{...gp,requestId:crypto.randomUUID(),action:'REJECT_MANUAL'})]);
 check(concurrent.filter(r=>r.status===200).length===1&&concurrent.filter(r=>r.status===409).length===1,'concurrent decisions commit once');
 const h=await fixture('0008'),hp=await payload(h);
 await query("UPDATE ins.Claim SET UpdatedAt=SYSUTCDATETIME() WHERE ClaimNumber=@h",{h});
 check((await decide(h,hp)).status===409,'row change invalidates form');
 const i=await fixture('0009'),ip=await payload(i);
 await query("INSERT ins.FieldCorrection(ExtractedFieldId,OldValue,NewValue,Reason,ChangedBy) SELECT TOP(1) ef.ExtractedFieldId,ef.NormalizedValue,ef.NormalizedValue,N'Test correction',(SELECT UserId FROM ins.AppUser WHERE Username='demo.staff') FROM ins.ExtractedField ef JOIN ins.ExtractionRun er ON er.ExtractionRunId=ef.ExtractionRunId JOIN ins.Claim c ON c.ClaimId=er.ClaimId WHERE c.ClaimNumber=@i",{i});
 check((await decide(i,ip)).status===409,'correction requires fresh evaluation');
 const j=await fixture('0010'),jp=await payload(j);
 await fixture('0010');
 check((await decide(j,jp)).status===409,'new duplicate after evaluation requires recheck');
 const k=await fixture('0011');
 assert.equal((await decide(k,await payload(k))).status,200);
 const l=await fixture('0011'),lp=await payload(l);
 await query(`DECLARE @cid bigint=(SELECT ClaimId FROM ins.Claim WHERE ClaimNumber=@k),
  @actor bigint=(SELECT UserId FROM ins.AppUser WHERE Username='demo.staff');
  EXEC ins.usp_SaveSettlement @ClaimId=@cid,@ActorUserId=@actor,@ApprovedAmount=100000,@CalculationNote=N'Isolated test fixture';
  EXEC ins.usp_ExecuteMockPayment @ClaimId=@cid,@ActorUserId=@actor,@IdempotencyKey=@request,@SimulateSuccess=1;`,{k,request:crypto.randomUUID()});
 check((await decide(l,{...lp,acknowledgeWarnings:true})).status===409,'newly paid duplicate prevents approval');
 // BUG-08: unknown ICD-10 sets AUTO_REJECTED rules R2_1/R2_2/R2_3 to UNKNOWN; reviewer can approve with warning acknowledgement.
 const m=await fixture('0012','VALID',false,true,'K35.8'),mp=await payload(m);
 check((await decide(m,mp)).status===409,'unknown ICD-10 requires warning acknowledgement');
 const mApproved=await decide(m,{...mp,acknowledgeWarnings:true});
 check(mApproved.status===200&&mApproved.body.WorkflowStatus==='PAYMENT_SETTLEMENT','unknown ICD-10 can be approved after verifying warnings');
 const mLines=await(await fetch(base+'/api/staff/claims/'+m+'/lines',{headers:{Cookie:staffCookie}})).json();
 check(!mLines.benefit.reasons.some(r=>/Rule R2_/.test(r)),'acknowledged UNKNOWN R2 rules do not block settlement');
 // BUG-20 (backend): supplement request is refused once in PAYMENT_SETTLEMENT.
 check((await post('/api/staff/claims/'+m+'/supplement',{version:1,requestId:crypto.randomUUID(),note:'Kiểm thử chặn bổ sung',items:[{category:'INVOICE',issue:'OTHER'}]},staffCookie)).status===409,'supplement refused in PAYMENT_SETTLEMENT');
 // BUG-10 (reject exit): unpaid claim in PAYMENT_SETTLEMENT can still be rejected manually.
 const mReject=await decide(m,await payload(m,'REJECT_MANUAL'));
 check(mReject.status===200&&mReject.body.WorkflowStatus==='REJECTED','unpaid PAYMENT_SETTLEMENT claim can exit via REJECT_MANUAL');
 await assert.rejects(()=>require('./decisions').decide({id:1,role:'FINANCE'},a,p));count++;
 await fs.mkdir('test-results',{recursive:true});await fs.writeFile('test-results/decisions-integration-report.json',JSON.stringify({passed:true,checks:count,isolatedFixtures:true,noUserClaimsChanged:true},null,2));
 console.log('PASS: '+count+' decision checks (approval, rejection, ownership, warnings, concurrent/stale actions, notifications and no payment).');
}
async function cleanup(){
 await query(`SET XACT_ABORT ON;BEGIN TRANSACTION;
 SELECT ClaimId INTO #ids FROM ins.Claim WHERE ClaimNumber IN(SELECT value FROM OPENJSON(@numbers));
 DELETE ins.PaymentAttempt WHERE ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE ins.Settlement WHERE ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE dm FROM ins.DuplicateMatch dm WHERE dm.InvoiceSnapshotId IN(SELECT InvoiceSnapshotId FROM ins.InvoiceSnapshot WHERE ClaimId IN(SELECT ClaimId FROM #ids)) OR dm.MatchedInvoiceSnapshotId IN(SELECT InvoiceSnapshotId FROM ins.InvoiceSnapshot WHERE ClaimId IN(SELECT ClaimId FROM #ids));
 DELETE tv FROM ins.TaxVerification tv JOIN ins.InvoiceSnapshot i ON i.InvoiceSnapshotId=tv.InvoiceSnapshotId WHERE i.ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE ins.InvoiceSnapshot WHERE ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE ins.ComparisonResult WHERE EvaluationRunId IN(SELECT EvaluationRunId FROM ins.EvaluationRun WHERE ClaimId IN(SELECT ClaimId FROM #ids));
 DELETE ins.EvaluationResult WHERE EvaluationRunId IN(SELECT EvaluationRunId FROM ins.EvaluationRun WHERE ClaimId IN(SELECT ClaimId FROM #ids));
 DELETE ins.EvaluationDocument WHERE ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE ins.StaffDecision WHERE ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE ins.EvaluationRun WHERE ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE ins.NotificationOutbox WHERE ClaimId IN(SELECT ClaimId FROM #ids);DELETE ins.ClaimEvent WHERE ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE fc FROM ins.FieldCorrection fc JOIN ins.ExtractedField ef ON ef.ExtractedFieldId=fc.ExtractedFieldId JOIN ins.ExtractionRun er ON er.ExtractionRunId=ef.ExtractionRunId WHERE er.ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE ins.ExtractedField WHERE ExtractionRunId IN(SELECT ExtractionRunId FROM ins.ExtractionRun WHERE ClaimId IN(SELECT ClaimId FROM #ids));
 DELETE ins.ExtractionRun WHERE ClaimId IN(SELECT ClaimId FROM #ids);DELETE ins.SubmissionDocument WHERE ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE ins.DocumentFile WHERE ClaimId IN(SELECT ClaimId FROM #ids);DELETE ins.ClaimSubmission WHERE ClaimId IN(SELECT ClaimId FROM #ids);DELETE ins.Claim WHERE ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE ins.MockTaxInvoice WHERE SellerTaxCode=@prefix;COMMIT;`,{numbers:JSON.stringify(numbers),prefix});
 for(const c of cookies)await post('/api/logout',{},c);
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(cleanup);
