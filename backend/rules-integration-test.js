'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs/promises');
const {query}=require('./db'),rules=require('./rules'),tax=require('./mock-tax');
const prefix='RULETEST-'+crypto.randomBytes(5).toString('hex'),taxcode=prefix;
let count=0;const numbers=[];
const check=(v,label)=>{assert.ok(v,label);count++;};
function documents(num){
 const field=(FieldCode,NormalizedValue)=>({FieldCode,NormalizedValue});
 return [
  {type:'INVOICE',fields:{PATIENT_NAME:'Nguyễn Văn An',TEMPLATE_NUMBER:'TEST-01',SERIES:'TEST/26E',INVOICE_NUMBER:num,SELLER_TAX_CODE:taxcode,TOTAL_AMOUNT:'2500000',INVOICE_DATE:'2026-10-15'}},
  {type:'COST_STATEMENT',fields:{PATIENT_NAME:'Nguyễn Văn An',TOTAL_AMOUNT:'2500000',MEDICAL_DATE:'2026-10-15',ICD10_CODE:'J02.9'}},
  {type:'PRESCRIPTION',fields:{PATIENT_NAME:'Nguyễn Văn An',PRESCRIPTION_DATE:'2026-10-15',ICD10_CODE:'J02.9'}}
 ].map(d=>({...d,storage:crypto.randomUUID()+'.png',fields:Object.entries(d.fields).map(([k,v])=>field(k,v))}));
}
async function make(num){
 const number='CLM-'+prefix+'-'+numbers.length;numbers.push(number);
 await query(`SET XACT_ABORT ON;BEGIN TRANSACTION;
 DECLARE @uid bigint,@pid bigint,@mid bigint,@cid bigint,@sid bigint;
 SELECT @pid=p.PolicyId,@uid=p.OwnerUserId,@mid=m.PolicyMemberId FROM ins.Policy p JOIN ins.PolicyMember m ON m.PolicyId=p.PolicyId WHERE p.PolicyNumber='HD-DEMO-001' AND m.MemberNumber='MB-DEMO-001-SELF';
 INSERT ins.Claim(ClaimNumber,CustomerUserId,PolicyId,PolicyMemberId,WorkflowStatus,SubmittedAt) VALUES(@number,@uid,@pid,@mid,'MANUAL_REVIEW',SYSUTCDATETIME());SET @cid=SCOPE_IDENTITY();
 INSERT ins.ClaimSubmission(ClaimId,SubmissionNo,DataVersion,DeclaredPolicyNumber,DeclaredMemberNumber,DeclaredFullName,DeclaredIdentityNumber,TreatmentType,VisitDate,HospitalName,Province,DiagnosisText,PayeeName,BankCode,BankName,BankAccountNumber,SubmittedBy)
 VALUES(@cid,1,1,'HD-DEMO-001','MB-DEMO-001-SELF',N'Nguyễn Văn An','DEMO-ID-A001','OUTPATIENT','2026-10-15',N'Cơ sở thử nghiệm',N'Hà Nội',N'Kiểm thử quy tắc','TEST','OTHER','TEST','00001',@uid);SET @sid=SCOPE_IDENTITY();
 DECLARE @type varchar(30),@storage varchar(100),@fields nvarchar(max),@doc bigint,@run bigint;
 DECLARE docs CURSOR LOCAL FAST_FORWARD FOR SELECT type,storage,fields FROM OPENJSON(@docs) WITH(type varchar(30),storage varchar(100),fields nvarchar(max) AS JSON);
 OPEN docs;FETCH NEXT FROM docs INTO @type,@storage,@fields;
 WHILE @@FETCH_STATUS=0 BEGIN
  INSERT ins.DocumentFile(ClaimId,DocumentTypeCode,OriginalFileName,StorageKey,MimeType,FileSizeBytes,Sha256,UploadedBy) VALUES(@cid,@type,@storage,@storage,'image/png',1,HASHBYTES('SHA2_256',@storage),@uid);SET @doc=SCOPE_IDENTITY();
  INSERT ins.SubmissionDocument VALUES(@sid,@doc,@cid);
  INSERT ins.ExtractionRun(ClaimId,DocumentFileId,EngineType,EngineVersion,StatusCode,ConfidenceScore,RawText,CompletedAt) VALUES(@cid,@doc,'TESSERACT','rules-integration-test','SUCCEEDED',1,N'Test fixture',SYSUTCDATETIME());SET @run=SCOPE_IDENTITY();
  INSERT ins.ExtractedField(ExtractionRunId,FieldCode,NormalizedValue,ConfidenceScore,ValueStatus)
  SELECT @run,FieldCode,NormalizedValue,1,'LOW_CONFIDENCE' FROM OPENJSON(@fields) WITH(FieldCode varchar(60),NormalizedValue nvarchar(2000));
  FETCH NEXT FROM docs INTO @type,@storage,@fields;
 END;CLOSE docs;DEALLOCATE docs;
 COMMIT;`,{number,docs:JSON.stringify(documents(num))});return number;
}
async function checks(number){
 const [rows]=await query(`SELECT r.RuleCode,r.Outcome FROM ins.EvaluationResult r WHERE r.EvaluationRunId=(SELECT MAX(e.EvaluationRunId) FROM ins.EvaluationRun e JOIN ins.Claim c ON c.ClaimId=e.ClaimId WHERE c.ClaimNumber=@number)`,{number});
 return Object.fromEntries(rows.map(r=>[r.RuleCode,r.Outcome]));
}
async function status(number,value){
 await query("UPDATE ins.Claim SET WorkflowStatus=@status,SettlementStage=CASE WHEN @status='PAID' THEN 'PAID_SUCCESS' ELSE NULL END WHERE ClaimNumber=@number",{number,status:value});
}
async function run(){
 const setup=await fs.readFile('database-design/11_rules_engine.sql','utf8');await query(setup);
 for(const [InvoiceNumber,StatusCode] of [['00010001','VALID'],['00010002','CANCELLED'],['00010003','REPLACED'],['00010004','NOT_FOUND'],['00010005','ERROR']]){
  await query("INSERT ins.MockTaxInvoice VALUES(@tax,'TEST-01','TEST/26E',@num,@status,N'Isolated integration fixture')",{tax:taxcode,num:InvoiceNumber,status:StatusCode});
 }
 const unknown=await tax.verify({SellerTaxCode:taxcode,TemplateNumber:'TEST-01',Series:'TEST/26E',InvoiceNumber:'999999'});
 check(unknown.status==='UNKNOWN','Outside fixture list is UNKNOWN');
 check((await tax.verify({})).status==='UNKNOWN','Missing keys are UNKNOWN');
 const a=await make('00010001'),first=await rules.evaluate(a);
 check(first.WorkflowStatus==='MANUAL_REVIEW'&&first.PrimaryIssueCode===null,'All rules pass at low OCR confidence');
 const c=await checks(a);check(c.R2_1==='PASS'&&c.R2_2==='NOT_APPLICABLE','Correct disease waiting class');
 check(c.R4_2==='PASS','Mock VALID persisted');
 const [[saved]]=await query(`SELECT COUNT(*) n FROM ins.EvaluationResult WHERE EvaluationRunId=@id; SELECT COUNT(*) n FROM ins.TaxVerification t JOIN ins.InvoiceSnapshot i ON i.InvoiceSnapshotId=t.InvoiceSnapshotId WHERE i.EvaluationRunId=@id;`,{id:first.EvaluationRunId});
 check(saved.n===18,'All 18 rule results persisted');
 const self=await rules.evaluate(a);check(self.PrimaryIssueCode===null,'Same claim reevaluation never matches itself');
 const b=await make('00010001'),open=await rules.evaluate(b);
 check(open.WorkflowStatus==='MANUAL_REVIEW'&&open.PrimaryIssueCode==='REVIEW_DUPLICATE_PENDING','Open duplicate warning without rejection');
 check((await checks(b)).R4_1==='PASS','Open duplicate does not fail paid duplicate rule');
 await status(a,'PAID');const paid=await rules.evaluate(b);
 check(paid.WorkflowStatus==='MANUAL_REVIEW'&&paid.PrimaryIssueCode===null,'A workflow status alone does not prove an invoice was paid');
 const [[dup]]=await query('SELECT COUNT(*) n FROM ins.DuplicateMatch WHERE InvoiceSnapshotId IN(SELECT InvoiceSnapshotId FROM ins.InvoiceSnapshot WHERE EvaluationRunId=@eid)',{eid:paid.EvaluationRunId});
 check(dup.n===0,'A claim without a payment attempt has no paid duplicate evidence');
 await status(a,'REJECTED');const rejected=await rules.evaluate(b);
 check(rejected.PrimaryIssueCode===null,'Previously rejected claim ignored');
 for(const [num,want] of [['00010002','FAIL'],['00010003','FAIL'],['00010004','FAIL'],['00010005','UNKNOWN'],['999999','UNKNOWN']]){
  const n=await make(num),r=await rules.evaluate(n);
  check((await checks(n)).R4_2===want,'Tax status persisted for '+num);
  check(r.WorkflowStatus==='MANUAL_REVIEW','Tax problem routes manual '+num);
 }
 const mismatch=await make('00010002');
 await query("UPDATE ins.ClaimSubmission SET VisitDate='2026-10-14' WHERE ClaimId=(SELECT ClaimId FROM ins.Claim WHERE ClaimNumber=@n)",{n:mismatch});
 await rules.evaluate(mismatch);check((await checks(mismatch)).R4_3_EVENT_DATE==='FAIL','Declaration/document date mismatch');

 const wrongType=await make('00010001');
 await query("UPDATE ins.ExtractionRun SET RawText=N'ĐƠN THUỐC' WHERE ClaimId=(SELECT ClaimId FROM ins.Claim WHERE ClaimNumber=@n) AND DocumentFileId IN(SELECT DocumentFileId FROM ins.DocumentFile WHERE DocumentTypeCode='INVOICE')",{n:wrongType});
 check((await rules.evaluate(wrongType)).WorkflowStatus==='PENDING_INFO','Wrong document heading routes supplement');
 check((await checks(wrongType)).R4_0_TYPE==='FAIL','Wrong document type result saved');
 const missingField=await make('00010001');
 await query("UPDATE f SET NormalizedValue=NULL,ValueStatus='MISSING' FROM ins.ExtractedField f JOIN ins.ExtractionRun e ON e.ExtractionRunId=f.ExtractionRunId WHERE e.ClaimId=(SELECT ClaimId FROM ins.Claim WHERE ClaimNumber=@n) AND f.FieldCode='INVOICE_NUMBER'",{n:missingField});
 check((await rules.evaluate(missingField)).WorkflowStatus==='PENDING_INFO','Missing invoice key routes supplement');
 check((await checks(missingField)).R4_0_FIELDS==='FAIL','Missing field result saved');
 const [[fieldNotice]]=await query("SELECT TOP(1) Body FROM ins.NotificationOutbox WHERE ClaimId=(SELECT ClaimId FROM ins.Claim WHERE ClaimNumber=@n) ORDER BY NotificationId DESC",{n:missingField});
 check(fieldNotice.Body.includes('Số hóa đơn')&&fieldNotice.Body.includes('Hóa đơn tài chính'),'Customer message identifies document and missing field');
 const unreadable=await make('00010001');
 await query("UPDATE ins.ExtractionRun SET StatusCode='FAILED' WHERE ClaimId=(SELECT ClaimId FROM ins.Claim WHERE ClaimNumber=@n) AND DocumentFileId IN(SELECT DocumentFileId FROM ins.DocumentFile WHERE DocumentTypeCode='INVOICE')",{n:unreadable});
 const pending=await rules.evaluate(unreadable);check(pending.WorkflowStatus==='PENDING_INFO','Unreadable document routes pending');
 const [[notice]]=await query("SELECT COUNT(*) n FROM ins.NotificationOutbox WHERE ClaimId=(SELECT ClaimId FROM ins.Claim WHERE ClaimNumber=@n) AND EventKey LIKE 'AUTO_INFO:%'",{n:unreadable});
 check(notice.n===1,'Automatic supplement notice persisted without impersonating staff');
 await assert.rejects(()=>rules.evaluate(b,{id:1,role:'CUSTOMER'}));count++;
 await assert.rejects(()=>rules.evaluate(b,null,{expectedVersion:99}));count++;
 console.log('PASS: '+count+' SQL rules integration checks.');
}
async function cleanup(){
 await query(`SET XACT_ABORT ON;BEGIN TRANSACTION;
 SELECT ClaimId INTO #ids FROM ins.Claim WHERE ClaimNumber IN(SELECT value FROM OPENJSON(@numbers));
 DELETE d FROM ins.DuplicateMatch d WHERE d.InvoiceSnapshotId IN(SELECT InvoiceSnapshotId FROM ins.InvoiceSnapshot WHERE ClaimId IN(SELECT ClaimId FROM #ids)) OR d.MatchedInvoiceSnapshotId IN(SELECT InvoiceSnapshotId FROM ins.InvoiceSnapshot WHERE ClaimId IN(SELECT ClaimId FROM #ids));
 DELETE t FROM ins.TaxVerification t JOIN ins.InvoiceSnapshot i ON i.InvoiceSnapshotId=t.InvoiceSnapshotId WHERE i.ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE ins.InvoiceSnapshot WHERE ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE ins.ComparisonResult WHERE EvaluationRunId IN(SELECT EvaluationRunId FROM ins.EvaluationRun WHERE ClaimId IN(SELECT ClaimId FROM #ids));
 DELETE ins.EvaluationResult WHERE EvaluationRunId IN(SELECT EvaluationRunId FROM ins.EvaluationRun WHERE ClaimId IN(SELECT ClaimId FROM #ids));
 DELETE ins.EvaluationDocument WHERE ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE ins.EvaluationRun WHERE ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE ins.NotificationOutbox WHERE ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE ins.ClaimEvent WHERE ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE ins.ExtractedField WHERE ExtractionRunId IN(SELECT ExtractionRunId FROM ins.ExtractionRun WHERE ClaimId IN(SELECT ClaimId FROM #ids));
 DELETE ins.ExtractionRun WHERE ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE ins.SubmissionDocument WHERE ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE ins.DocumentFile WHERE ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE ins.ClaimSubmission WHERE ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE ins.Claim WHERE ClaimId IN(SELECT ClaimId FROM #ids);
 DELETE ins.MockTaxInvoice WHERE SellerTaxCode=@tax;COMMIT;`,{numbers:JSON.stringify(numbers),tax:taxcode});
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(cleanup);
