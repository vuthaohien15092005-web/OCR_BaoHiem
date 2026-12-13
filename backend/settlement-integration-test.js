'use strict';

// Run against the local dev server and SQL database after migration 15.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {query}=require('./db');
const {submit}=require('./claims');

const base='http://127.0.0.1:'+(process.env.PORT||4173);
const prefix='SETTLE-'+crypto.randomBytes(8).toString('hex').toUpperCase();
const username=key=>prefix+'-'+key;
const accounts=Object.fromEntries(Object.entries({reviewer:'ASSESSOR',owner:'CUSTOMER',outsider:'CUSTOMER'}).map(([key,role])=>[
 key,{name:username(key),role,token:crypto.randomBytes(32).toString('hex')},
]));
const full=prefix+'-FULL',limited=prefix+'-LIMITED';
let checks=0;

function check(actual,expected,label){
 assert.deepEqual(actual,expected,label);
 checks++;
}

async function request(path,{body,user='reviewer',origin=base}={}){
 const headers={Origin:origin};
 if(user)headers.Cookie='claimdesk_session='+accounts[user].token;
 if(body)headers['Content-Type']='application/json';
 const response=await fetch(base+path,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,
  signal:AbortSignal.timeout(90000)});
 return {status:response.status,data:await response.json()};
}

const claimPath=(number,suffix='')=>'/api/staff/claims/'+number+suffix;
const lines=(number,options)=>request(claimPath(number,'/lines'),options);
const pay=(number,body,options)=>request(claimPath(number,'/tranche'),{...options,body});
const state=async number=>{
 const {status,data}=await lines(number);
 assert.equal(status,200,JSON.stringify(data));
 return data;
};
const keys=({version,rowVersion},requestId=crypto.randomUUID())=>({version,rowVersion,requestId});
const tranche=(data,trancheNo=data.trancheNo)=>({...keys(data),trancheNo,note:'Kiểm thử chi trả mô phỏng',
 requestInfoForDisputed:false,supplementMessage:''});
const assessment=(state,decide)=>state.lines.map(line=>({lineNo:line.lineNo,description:line.description,
 quantity:line.quantity,unitPrice:line.unitPrice,lineAmount:line.lineAmount,category:decide(line),reason:line.locked?line.reason:'Đối soát chứng từ thử nghiệm'}));

async function setup(){
 const fixtureAccounts=Object.values(accounts).map(({name,role,token})=>
  ({name,role,hash:crypto.createHash('sha256').update(token).digest('hex')}));
 await query(`SET XACT_ABORT ON; BEGIN TRANSACTION;
 DECLARE @accounts TABLE(name nvarchar(100),role varchar(20),tokenHash char(64));
 INSERT @accounts SELECT name,role,tokenHash FROM OPENJSON(@accountsJson) WITH(name nvarchar(100),role varchar(20),tokenHash char(64) '$.hash');
 INSERT ins.Person(FullName) SELECT name FROM @accounts;
 INSERT ins.AppUser(PersonId,Username,RoleCode,IsEnabled)
 SELECT p.PersonId,a.name,a.role,1 FROM @accounts a JOIN ins.Person p ON p.FullName=a.name;
 INSERT ins.WebSession(TokenHash,UserId,ExpiresAt)
 SELECT a.tokenHash,u.UserId,DATEADD(hour,1,SYSUTCDATETIME()) FROM @accounts a JOIN ins.AppUser u ON u.Username=a.name;
 INSERT ins.Policy(PolicyNumber,OwnerUserId,PolicyholderPersonId,EffectiveDate,ExpiryDate)
 SELECT policyPlan.PolicyNumber,u.UserId,u.PersonId,'2026-01-01','2027-12-31' FROM ins.AppUser u
 CROSS JOIN (VALUES(@full),(@limited)) policyPlan(PolicyNumber) WHERE u.Username=@owner;
 INSERT ins.PolicyMember(PolicyId,PersonId,MemberNumber,RelationshipCode,CoverageStart,CoverageEnd)
 SELECT PolicyId,PolicyholderPersonId,PolicyNumber,'SELF',EffectiveDate,ExpiryDate FROM ins.Policy WHERE PolicyNumber IN(@full,@limited);
 INSERT ins.PolicyBenefit(PolicyId,TreatmentType,CoPayPercent,PerVisitLimit,AnnualLimit)
 SELECT PolicyId,b.TreatmentType,b.CoPayPercent,b.PerVisitLimit,b.AnnualLimit
 FROM ins.Policy CROSS JOIN (VALUES('OUTPATIENT',20,1000000,20000000),('INPATIENT',0,50000000,100000000)) b(TreatmentType,CoPayPercent,PerVisitLimit,AnnualLimit)
 WHERE PolicyNumber=@full;
 INSERT ins.PolicyBenefit(PolicyId,TreatmentType,CoPayPercent,PerVisitLimit,AnnualLimit)
 SELECT PolicyId,b.TreatmentType,b.CoPayPercent,b.PerVisitLimit,b.AnnualLimit
 FROM ins.Policy CROSS JOIN (VALUES('OUTPATIENT',20,1000000,1500000),('INPATIENT',0,50000000,100000000)) b(TreatmentType,CoPayPercent,PerVisitLimit,AnnualLimit)
 WHERE PolicyNumber=@limited;
 INSERT ins.PolicyStatusPeriod(PolicyId,StatusCode,ValidFrom,ValidTo)
 SELECT PolicyId,'ACTIVE',EffectiveDate,ExpiryDate FROM ins.Policy WHERE PolicyNumber IN(@full,@limited);
 COMMIT;`,{accountsJson:JSON.stringify(fixtureAccounts),owner:accounts.owner.name,full,limited});
}

// pages: the cost statement is sent as that many files (lines split across them).
// carry: document types whose files from the previous submission stay in this supplement, as a customer who keeps the old photo.
async function fixture(label,{invoice=label,policy=full,version=1,ruleFail=false,fallback=false,total=2000000,serviceDate='2026-10-15',
 treatment='OUTPATIENT',pages=1,carry=[],replace=[],misread=0,corrected=false,lastPageTotal=false,part=null}={}){
 const number='CLM-'+prefix+'-'+label;
 // misread: this submission's OCR reads line 1 with a different amount (a re-shot photo read differently).
 const billLines=[{no:1,description:'Khám bệnh',quantity:1,unitPrice:500000+misread,amount:500000+misread},
  {no:2,description:'Thuốc cần đối soát',quantity:2,unitPrice:600000,amount:1200000},
  {no:3,description:'Vitamin',quantity:1,unitPrice:total-1700000,amount:total-1700000}];
 if(corrected)billLines.splice(1,1,{no:2,description:'Thuốc đã đối soát',quantity:1,unitPrice:550000,amount:550000},
  {no:4,description:'Khoản không thuộc quyền lợi',quantity:1,unitPrice:650000,amount:650000});
 const page=(lines,index)=>({type:'COST_STATEMENT',lines,
  fields:{...(!lastPageTotal||index===1?{TOTAL_AMOUNT:String(total)}:{}),PATIENT_NAME:accounts.owner.name,MEDICAL_DATE:serviceDate,ICD10_CODE:'J02.9'}});
 const statement=(pages===1?[billLines]:[billLines.slice(0,2),billLines.slice(2)]).map(page)
  .filter((_,index)=>part===null||index===part);
 const clinical=treatment==='INPATIENT'
  ?{type:'DISCHARGE_SUMMARY',lines:[],fields:{PATIENT_NAME:accounts.owner.name,ADMISSION_DATE:serviceDate,DISCHARGE_DATE:serviceDate,ICD10_CODE:'J02.9'}}
  :{type:'PRESCRIPTION',lines:[],fields:{PATIENT_NAME:accounts.owner.name,PRESCRIPTION_DATE:serviceDate,ICD10_CODE:'J02.9'}};
 const documents=[
  {type:'INVOICE',lines:fallback?billLines:[],fields:{TEMPLATE_NUMBER:'01',SERIES:'AA/26E',INVOICE_NUMBER:invoice,SELLER_TAX_CODE:prefix,
   TOTAL_AMOUNT:String(total),PATIENT_NAME:accounts.owner.name,INVOICE_DATE:serviceDate}},
  ...(!fallback?statement:[]),
  clinical,
 ].map(doc=>({...doc,storage:crypto.randomUUID()+'.png',fields:Object.entries(doc.fields).map(([code,value])=>({code,value}))}));
 await query(`SET XACT_ABORT ON; BEGIN TRANSACTION;
 DECLARE @uid bigint,@actor bigint,@pid bigint,@mid bigint,@cid bigint,@sid bigint,@eid bigint,@rule int;
 SELECT @uid=UserId FROM ins.AppUser WHERE Username=@owner;
 SELECT @actor=UserId FROM ins.AppUser WHERE Username=@reviewer;
 SELECT @pid=p.PolicyId,@mid=m.PolicyMemberId FROM ins.Policy p JOIN ins.PolicyMember m ON m.PolicyId=p.PolicyId
 WHERE p.PolicyNumber=@policy AND p.OwnerUserId=@uid;
 SELECT @rule=RuleSetId FROM ins.RuleSet WHERE VersionCode='DEMO_RULES_V6_DOCUMENTS' AND IsPublished=1;
 IF @rule IS NULL THROW 52800,'The dev rules migration is required.',1;
 IF @version=1 BEGIN
  INSERT ins.Claim(ClaimNumber,CustomerUserId,PolicyId,PolicyMemberId,WorkflowStatus,SettlementStage,SubmittedAt)
  VALUES(@number,@uid,@pid,@mid,'PAYMENT_SETTLEMENT','WAITING_AMOUNT_ENTRY',SYSUTCDATETIME());
  SET @cid=SCOPE_IDENTITY();
 END ELSE BEGIN
  SELECT @cid=ClaimId FROM ins.Claim WHERE ClaimNumber=@number AND CustomerUserId=@uid AND WorkflowStatus='PENDING_INFO'
   AND CurrentDataVersion=CONVERT(int,@version)-1;
  IF @cid IS NULL THROW 52801,'Fixture is not awaiting a supplement.',1;
  UPDATE ins.Claim SET CurrentDataVersion=@version,WorkflowStatus='PAYMENT_SETTLEMENT',SettlementStage='WAITING_AMOUNT_ENTRY',
   UpdatedAt=SYSUTCDATETIME() WHERE ClaimId=@cid;
 END;
 INSERT ins.ClaimSubmission(ClaimId,SubmissionNo,DataVersion,DeclaredPolicyNumber,DeclaredMemberNumber,DeclaredFullName,
  TreatmentType,VisitDate,AdmissionDate,DischargeDate,HospitalName,Province,DiagnosisText,ClaimAmount,PayeeName,BankCode,BankName,BankAccountNumber,SubmittedBy)
 VALUES(@cid,@version,@version,@policy,@policy,@owner,@treatment,CASE WHEN @treatment='OUTPATIENT' THEN @serviceDate END,
  CASE WHEN @treatment='INPATIENT' THEN @serviceDate END,CASE WHEN @treatment='INPATIENT' THEN @serviceDate END,
  N'Cơ sở thử nghiệm',N'Hà Nội',N'Hồ sơ thử nghiệm chi trả',@total,@owner,'OTHER','MOCK','00001',@uid);
 SET @sid=SCOPE_IDENTITY();
 IF @version>1 UPDATE ins.SupplementRequest SET StatusCode='RESPONDED',ResponseSubmissionId=@sid,RespondedAt=SYSUTCDATETIME()
  WHERE ClaimId=@cid AND StatusCode='OPEN';
 INSERT ins.EvaluationRun(ClaimId,SubmissionId,DataVersion,RuleSetId,StatusCode,AutoRoute,InputSnapshotJson,TriggeredBy,CompletedAt)
 VALUES(@cid,@sid,@version,@rule,'COMPLETED','MANUAL_REVIEW',N'{"mode":"AUTOMATED_RULES","automatedRulesExecuted":true,"billEvidenceVersion":"2"}',@actor,SYSUTCDATETIME());
 SET @eid=SCOPE_IDENTITY();
 INSERT ins.EvaluationResult(EvaluationRunId,RuleSetId,RuleCode,Outcome)
 SELECT @eid,@rule,RuleCode,CASE WHEN @ruleFail=1 AND RuleCode='R4_1' THEN 'FAIL' ELSE 'PASS' END
 FROM ins.RuleDefinition WHERE RuleSetId=@rule;
 DECLARE @type varchar(30),@storage varchar(100),@fields nvarchar(max),@doc bigint,@run bigint;
 DECLARE docs CURSOR LOCAL FAST_FORWARD FOR
  SELECT type,storage,fields,lines FROM OPENJSON(@docs) WITH(type varchar(30),storage varchar(100),fields nvarchar(max) AS JSON,lines nvarchar(max) AS JSON);
 DECLARE @lines nvarchar(max),@prior bigint;
 OPEN docs; FETCH NEXT FROM docs INTO @type,@storage,@fields,@lines;
 WHILE @@FETCH_STATUS=0 BEGIN
  SET @prior=NULL;
  IF @type IN(SELECT value FROM OPENJSON(@replace))
   SELECT TOP(1) @prior=f.DocumentFileId FROM ins.DocumentFile f
    JOIN ins.SubmissionDocument sd ON sd.DocumentFileId=f.DocumentFileId
    JOIN ins.ClaimSubmission s ON s.SubmissionId=sd.SubmissionId
    WHERE f.ClaimId=@cid AND f.DocumentTypeCode=@type AND s.SubmissionNo=CONVERT(int,@version)-1
     AND NOT EXISTS(SELECT 1 FROM ins.DocumentFile n WHERE n.ReplacesFileId=f.DocumentFileId)
    ORDER BY f.DocumentFileId;
  INSERT ins.DocumentFile(ClaimId,DocumentTypeCode,OriginalFileName,StorageKey,MimeType,FileSizeBytes,Sha256,UploadedBy,ReplacesFileId)
  VALUES(@cid,@type,@storage,@storage,'image/png',1,HASHBYTES('SHA2_256',@storage),@uid,@prior);
  SET @doc=SCOPE_IDENTITY();
  INSERT ins.SubmissionDocument(SubmissionId,DocumentFileId,ClaimId) VALUES(@sid,@doc,@cid);
  INSERT ins.ExtractionRun(ClaimId,DocumentFileId,EngineType,EngineVersion,StatusCode,CompletedAt)
  VALUES(@cid,@doc,'TESSERACT','settlement-test','SUCCEEDED',SYSUTCDATETIME());
  SET @run=SCOPE_IDENTITY();
  INSERT ins.ExtractedField(ExtractionRunId,FieldCode,NormalizedValue,ValueStatus)
  SELECT @run,code,value,'READ' FROM OPENJSON(@fields) WITH(code varchar(60),value nvarchar(2000));
  INSERT ins.EvaluationDocument(EvaluationRunId,ClaimId,DocumentFileId,ExtractionRunId,EffectiveFieldsJson)
  VALUES(@eid,@cid,@doc,@run,N'{}');
  IF @type='INVOICE' INSERT ins.InvoiceSnapshot(EvaluationRunId,ClaimId,DocumentFileId,TemplateNumber,Series,InvoiceNumber,SellerTaxCode,TotalAmount)
  VALUES(@eid,@cid,@doc,'01','AA/26E',@invoice,@tax,@total);
  INSERT ins.ExtractedLineItem(ExtractionRunId,[LineNo],Description,Quantity,UnitPrice,LineAmount)
  SELECT @run,no,description,quantity,unitPrice,amount FROM OPENJSON(@lines)
   WITH(no int,description nvarchar(1000),quantity decimal(18,4),unitPrice decimal(19,2),amount decimal(19,2));
  FETCH NEXT FROM docs INTO @type,@storage,@fields,@lines;
 END;
 CLOSE docs; DEALLOCATE docs;
 -- Files the customer kept from the previous submission: same file rows, linked again to this submission.
 INSERT ins.SubmissionDocument(SubmissionId,DocumentFileId,ClaimId)
 SELECT @sid,sd.DocumentFileId,@cid FROM ins.SubmissionDocument sd JOIN ins.ClaimSubmission s ON s.SubmissionId=sd.SubmissionId
 JOIN ins.DocumentFile f ON f.DocumentFileId=sd.DocumentFileId
 WHERE s.ClaimId=@cid AND s.SubmissionNo=CONVERT(int,@version)-1 AND f.DocumentTypeCode IN(SELECT value FROM OPENJSON(@carry));
 INSERT ins.EvaluationDocument(EvaluationRunId,ClaimId,DocumentFileId,ExtractionRunId,EffectiveFieldsJson)
 SELECT @eid,@cid,sd.DocumentFileId,x.ExtractionRunId,N'{}' FROM ins.SubmissionDocument sd
 CROSS APPLY(SELECT TOP(1) ExtractionRunId FROM ins.ExtractionRun WHERE DocumentFileId=sd.DocumentFileId ORDER BY ExtractionRunId DESC)x
 WHERE sd.SubmissionId=@sid AND NOT EXISTS(SELECT 1 FROM ins.EvaluationDocument WHERE EvaluationRunId=@eid AND DocumentFileId=sd.DocumentFileId);
 INSERT ins.StaffDecision(ClaimId,EvaluationRunId,ActionCode,Reason,DecidedBy)
 VALUES(@cid,@eid,'APPROVE_CONDITIONS',N'Điều kiện của bộ dữ liệu kiểm thử',@actor);
 COMMIT;`,{number,invoice,policy,version,ruleFail:ruleFail?1:0,total,serviceDate,treatment,carry:JSON.stringify(carry),
  replace:JSON.stringify(replace),tax:prefix,docs:JSON.stringify(documents),owner:accounts.owner.name,reviewer:accounts.reviewer.name});
 return number;
}

async function confirm(number,choose=line=>line.suggestedCategory){
 const before=await state(number);
 const payload={...keys(before),lines:assessment(before,choose)};
 const result=await lines(number,{body:payload});
 assert.equal(result.status,200,JSON.stringify(result.data));
 return {before,payload,result:result.data,after:await state(number)};
}

async function ledger(number){
 const [[row]]=await query(`SELECT c.WorkflowStatus,
  (SELECT COUNT(*) FROM ins.Settlement WHERE ClaimId=c.ClaimId) SettlementCount,
  (SELECT COUNT(*) FROM ins.PaymentAttempt WHERE ClaimId=c.ClaimId) AttemptCount,
  (SELECT COUNT(*) FROM ins.ClaimEvent WHERE ClaimId=c.ClaimId AND EventType='MOCK_PAYMENT_NO_BALANCE') ZeroCloseCount
  FROM ins.Claim c WHERE c.ClaimNumber=@number;`,{number});
 return row;
}

async function run(){
 await setup();
 await billEvidenceRegressions();
 const a=await fixture('A');
 const draft=await state(a);
 check(draft.lines.map(line=>[line.description,line.suggestedCategory,line.confirmedBy]),[
  ['Khám bệnh','COVERED',null],['Thuốc cần đối soát','COVERED',null],['Vitamin','EXCLUDED',null],
 ],'OCR drafts have suggestions only');
 check([draft.benefit.disputedCost,draft.benefit.patientShareSoFar],[2000000,0],'draft costs stay disputed');
 check((await lines(a,{user:'owner'})).status,403,'customer cannot list internal lines');
 check((await pay(a,tranche(draft),{origin:'http://localhost:1'})).status,403,'origin is required');
 check((await pay(a,tranche(draft,2))).status,409,'E3.3 tranche 2 requires tranche 1');

 const confirmed=await confirm(a,line=>line.lineNo===2?'UNCERTAIN':line.suggestedCategory);
 check(confirmed.after.lines.every(line=>line.confirmedBy!=null&&line.confirmedAt),true,'staff line confirmations recorded');
 check((await lines(a,{body:confirmed.payload})).data.replayed,true,'line confirmation replays with stale rowVersion');
 check((await lines(a,{body:{...confirmed.payload,requestId:crypto.randomUUID()}})).status,409,'other request with stale rowVersion rejected');
 const first={...tranche(confirmed.after),requestInfoForDisputed:true,supplementMessage:'Gửi bảng kê chi tiết khoản thuốc.'};
 const paid1=await pay(a,{...first,amount:9000000});
 check([paid1.status,paid1.data.amount,paid1.data.workflowStatus],[200,400000,'PENDING_INFO'],'E3.1 calculate server-side and open supplement');
 const replay=await pay(a,first);
 check([replay.status,replay.data.replayed,replay.data.paymentAttemptId],[200,true,paid1.data.paymentAttemptId],'E3.3 replay returns original attempt');
 check((await pay(a,{...first,trancheNo:2,requestInfoForDisputed:false})).status,409,'E3.5 request ID cannot move between tranches');
 const [[partial],attempts,items]=await query(`SELECT WorkflowStatus,SettlementStage FROM ins.Claim WHERE ClaimNumber=@number;
  SELECT a.TrancheNo,a.StatusCode,a.ModeCode,s.ApprovedAmount FROM ins.PaymentAttempt a JOIN ins.Settlement s ON s.SettlementId=a.SettlementId
  JOIN ins.Claim c ON c.ClaimId=a.ClaimId WHERE c.ClaimNumber=@number;
  SELECT i.DocumentTypeCode,i.Instruction FROM ins.SupplementItem i JOIN ins.SupplementRequest r ON r.SupplementRequestId=i.SupplementRequestId
  JOIN ins.Claim c ON c.ClaimId=r.ClaimId WHERE c.ClaimNumber=@number AND r.StatusCode='OPEN';`,{number:a});
 check(partial,{WorkflowStatus:'PENDING_INFO',SettlementStage:null},'E3.1 claim remains open');
 check(attempts,[{TrancheNo:1,StatusCode:'SUCCEEDED',ModeCode:'MOCK',ApprovedAmount:400000}],'E3.1 exactly one mock attempt');
 check(items,[{DocumentTypeCode:'COST_STATEMENT',Instruction:'Dòng 2 · Thuốc cần đối soát · 1.200.000 ₫'}],'request identifies only disputed items');
 const ownerList=await request('/api/claims',{user:'owner'});
 check(ownerList.data.claims.find(c=>c.id===a).partialPayment,
  {receivedAmount:400000,pendingAmount:600000,requiredItems:items.map(i=>i.Instruction)},'customer sees own payment and instructions only');
 check((await request('/api/claims',{user:'outsider'})).data.claims.some(c=>c.id===a),false,'other customer cannot see payment data');

 const duplicate=await fixture('DUP',{invoice:'A'});
 const dup=await confirm(duplicate);
 check((await pay(duplicate,tranche(dup.after))).status,409,'E3.4 payment checks duplicates even after an earlier pass');
 await query("UPDATE ins.Claim SET WorkflowStatus='MANUAL_REVIEW',SettlementStage=NULL WHERE ClaimNumber=@number",{number:duplicate});
 const evaluated=await request(claimPath(duplicate,'/evaluate'),{body:{}});
 assert.equal(evaluated.status,200,JSON.stringify(evaluated.data));
 const [[rule]]=await query(`SELECT TOP(1) r.Outcome FROM ins.EvaluationResult r JOIN ins.EvaluationRun e ON e.EvaluationRunId=r.EvaluationRunId
  JOIN ins.Claim c ON c.ClaimId=e.ClaimId WHERE c.ClaimNumber=@number AND r.RuleCode='R4_1' ORDER BY e.EvaluationRunId DESC;`,{number:duplicate});
 check([rule.Outcome,(await ledger(duplicate)).AttemptCount,(await ledger(a)).AttemptCount],[ 'FAIL',0,1],
  'E3.4 rule classifies the invoice as paid and no extra attempt is made');

 // Insert the supplemented version and its completed review without scheduling an OCR worker.
 await fixture('A',{version:2});
 const next=await confirm(a);
 check([next.before.version,next.before.lines.map(line=>[line.locked,line.confirmedBy!=null])],[2,[[true,true],[false,false],[true,true]]],
  'supplement carries paid lines confirmed and locked; the doubtful line must be decided again');
 const second=await pay(a,tranche(next.after));
 check([second.status,second.data.amount,second.data.workflowStatus],[200,600000,'PAID'],'E3.2 remaining benefit paid after supplement');
 check([paid1.data.amount+second.data.amount,(await ledger(a)).AttemptCount],[next.after.benefit.benefit,2],'E3.2 combined amount capped at entitlement');

 const failed=await fixture('FAIL',{ruleFail:true});
 const blocked=await confirm(failed);
 check([blocked.after.benefit.blocked,(await pay(failed,tranche(blocked.after))).status],[true,409],'E2.5 claim rule failure blocks payment');
 const failedLedger=await ledger(failed);
 check([failedLedger.SettlementCount,failedLedger.AttemptCount],[0,0],'E2.5 no settlement or attempt');

 const zero=await fixture('ZERO');
 const zeroReady=await confirm(zero);
 const replacement=assessment(zeroReady.after,line=>line.category).find(line=>line.lineNo===3);
 const changed=await lines(zero,{body:{...keys(zeroReady.after),lines:[
  {lineNo:replacement.lineNo,remove:true},{...replacement,lineNo:null},
 ]}});
 const edited=await state(zero);
 check([changed.status,edited.lines.map(line=>line.lineNo),edited.benefit.benefit],[200,[1,2,4],1000000],
  'staff can remove an OCR draft row and add a manual replacement');
 const parallel=await Promise.all([pay(zero,tranche(edited)),pay(zero,tranche(edited))]);
 check(parallel.map(r=>r.status).sort(),[200,409],'E3.5 parallel requests with different IDs pay once');
 const winner=parallel.find(r=>r.status===200);
 check([winner.data.amount,winner.data.workflowStatus],[1000000,'PAID'],'BUG-11 tranche 1 with nothing disputed closes directly as PAID');
 check(await ledger(zero),{WorkflowStatus:'PAID',SettlementCount:1,AttemptCount:1,ZeroCloseCount:0},'BUG-11 single payment closes claim');

 const zeroT2=await fixture('ZERO-T2');
 const zt1=await confirm(zeroT2,line=>line.lineNo===2?'UNCERTAIN':line.suggestedCategory);
 check((await pay(zeroT2,tranche(zt1.after))).data.workflowStatus,'PAYMENT_SETTLEMENT','E3.6 partial tranche 1 leaves disputed line open');
 const zt2Ready=await confirm(zeroT2,line=>line.locked?line.category:'EXCLUDED');
 const close=tranche(zt2Ready.after);
 const closed=await pay(zeroT2,close);
 check([closed.status,closed.data.amount,closed.data.paymentAttemptId,closed.data.workflowStatus],[200,0,null,'PAID'],'E3.6 zero balance closes');
 check((await pay(zeroT2,close)).data.replayed,true,'zero-balance closure is also idempotent');
 check(await ledger(zeroT2),{WorkflowStatus:'PAID',SettlementCount:1,AttemptCount:1,ZeroCloseCount:1},'E3.6 no zero payment or settlement');

 const yearlyA=await fixture('YEAR-A',{policy:limited}),yearlyB=await fixture('YEAR-B',{policy:limited});
 const aReady=await confirm(yearlyA),bReady=await confirm(yearlyB);
 const annual=await Promise.all([pay(yearlyA,tranche(aReady.after)),pay(yearlyB,tranche(bReady.after))]);
 check(annual.map(r=>r.status),[200,200],'E3.7 both claims use the shared annual limit');
 check(annual.map(r=>r.data.amount).sort((x,y)=>x-y),[500000,1000000],'E3.7 total payments respect the annual limit under concurrency');
 const followingYear=await fixture('YEAR-C',{policy:limited,serviceDate:'2027-01-01'});
 const newYearReady=await confirm(followingYear);
 const newYear=await pay(followingYear,tranche(newYearReady.after));
 check([newYearReady.after.annualRemaining,newYear.status,newYear.data.amount],[1500000,200,1000000],
  'E3.7 the next policy year has its own balance');

 await supplementKeepsOldStatement();
 await round4Regressions();
}

const sum=lines=>lines.reduce((total,line)=>total+line.lineAmount,0);
const billView=data=>data.lines.map(line=>[line.description,line.lineAmount]);
const expectedBill=[['Khám bệnh',500000],['Thuốc cần đối soát',1200000],['Vitamin',300000]];
const awaitSupplement=number=>query(`UPDATE ins.Claim SET WorkflowStatus='PENDING_INFO',SettlementStage=NULL WHERE ClaimNumber=@number;`,{number});
const typeCount=(number,type)=>query(`SELECT COUNT(*) Files FROM ins.SubmissionDocument sd JOIN ins.DocumentFile f ON f.DocumentFileId=sd.DocumentFileId
 JOIN ins.Claim c ON c.ClaimId=f.ClaimId JOIN ins.ClaimSubmission s ON s.SubmissionId=sd.SubmissionId AND s.DataVersion=c.CurrentDataVersion
 WHERE c.ClaimNumber=@number AND f.DocumentTypeCode=@type;`,{number,type}).then(([[row]])=>row.Files);

async function evaluate(number){
 const result=await request(claimPath(number,'/evaluate'),{body:{}});
 assert.equal(result.status,200,JSON.stringify(result.data));
 return result.data;
}

async function allowTax(...numbers){
 await query(`INSERT ins.MockTaxInvoice(SellerTaxCode,TemplateNumber,Series,InvoiceNumber,StatusCode,Description)
  SELECT @tax,'01','AA/26E',value,'VALID',N'Isolated test fixture' FROM OPENJSON(@numbers);`,{tax:prefix,numbers:JSON.stringify(numbers)});
}

async function approve(number,evaluationId){
 const current=await state(number);
 const result=await request(claimPath(number,'/decision'),{body:{...keys(current),evaluationId,action:'APPROVE_CONDITIONS',
  reason:'Kiểm tra chứng từ',customerMessage:'Đã kiểm tra chứng từ'}});
 assert.equal(result.status,200,JSON.stringify(result.data));
}

async function billEvidenceRegressions(){
 const replace=await fixture('REPLACE-PORTAL');
 await awaitSupplement(replace);
 const [uploads]=await query(`DECLARE @cid bigint=(SELECT ClaimId FROM ins.Claim WHERE ClaimNumber=@number);
  INSERT ins.PortalUpload(UploadId,UserId,DocumentTypeCode,OriginalFileName,StorageKey,MimeType,FileSizeBytes,Sha256,DocumentFileId)
  SELECT NEWID(),UploadedBy,DocumentTypeCode,OriginalFileName,StorageKey,MimeType,FileSizeBytes,Sha256,DocumentFileId
  FROM ins.DocumentFile WHERE ClaimId=@cid;
  DECLARE @new uniqueidentifier=NEWID();
  INSERT ins.PortalUpload(UploadId,UserId,DocumentTypeCode,OriginalFileName,StorageKey,MimeType,FileSizeBytes,Sha256)
  SELECT @new,CustomerUserId,'COST_STATEMENT','new-statement.png',CONVERT(varchar(36),@new)+'.png','image/png',1,HASHBYTES('SHA2_256',CONVERT(varchar(36),@new))
  FROM ins.Claim WHERE ClaimId=@cid;
  SELECT CONVERT(varchar(36),UploadId) UploadId,UserId,DocumentTypeCode,DocumentFileId
  FROM ins.PortalUpload WHERE UploadId=@new OR DocumentFileId IN(SELECT DocumentFileId FROM ins.DocumentFile WHERE ClaimId=@cid);`,{number:replace});
 const originalStatement=uploads.find(u=>u.DocumentTypeCode==='COST_STATEMENT'&&u.DocumentFileId!=null);
 const newStatement=uploads.find(u=>u.DocumentFileId==null);
 const customer={id:newStatement.UserId,role:'CUSTOMER'};
 const supplement={existingId:replace,version:1,requestId:crypto.randomUUID(),
  fileIds:uploads.map(u=>u.UploadId),form:{policy:full,member:full,treatment:'OUTPATIENT',visitDate:'2026-10-15',
   hospital:'Cơ sở thử nghiệm',province:'Hà Nội',diagnosis:'Khám bệnh',payee:accounts.owner.name,bank:'MOCK',bankAccount:'00001'}};
 await query(`UPDATE added SET Sha256=original.Sha256 FROM ins.PortalUpload added
  CROSS JOIN ins.PortalUpload original WHERE added.UploadId=@added AND original.UploadId=@original;`,
 {added:newStatement.UploadId,original:originalStatement.UploadId});
 await assert.rejects(submit(customer,supplement),{status:409,message:/trùng nội dung trong cùng loại/});
 check(await typeCount(replace,'COST_STATEMENT'),1,'adding an identical kept statement is refused without saving another copy');
 supplement.form.documentReplacements=[{uploadId:newStatement.UploadId,replacesFileId:originalStatement.DocumentFileId}];
 await submit(customer,supplement);
 const [[link]]=await query(`SELECT f.ReplacesFileId FROM ins.DocumentFile f
  JOIN ins.PortalUpload u ON u.DocumentFileId=f.DocumentFileId WHERE u.UploadId=@id;`,{id:newStatement.UploadId});
 check([link.ReplacesFileId,(await state(replace)).lines.length],
  [originalStatement.DocumentFileId,0],'portal replacement records the link and only the new statement supplies drafts');

 const overlap=await fixture('OVERLAP');
 await awaitSupplement(overlap);
 await fixture('OVERLAP',{version:2,carry:['COST_STATEMENT']});
 const duplicates=await state(overlap);
 check([duplicates.lines.length,duplicates.canPay,duplicates.reviewNotes.some(note=>note.includes('nhiều ảnh bảng kê'))],
  [6,false,true],'an added re-shot statement is flagged and left for staff reconciliation');
 const keep=assessment(duplicates,line=>line.suggestedCategory).slice(0,3);
 const remove=duplicates.lines.slice(3).map(line=>({lineNo:line.lineNo,remove:true}));
 check((await lines(overlap,{body:{...keys(duplicates),lines:[...keep,...remove]}})).status,200,'staff can remove the overlapping copy');
 check((await state(overlap)).canPay,true,'one reconciled set of statement lines can be paid');

 await ocrDraftRegression();
 await allowTax('ADD','EXTRA','RECOVER','OTHER','NO-PROOF','TOTALS');
 const add=await fixture('ADD',{pages:2,part:0,lastPageTotal:true});
 await awaitSupplement(add);
 await fixture('ADD',{version:2,pages:2,part:1,lastPageTotal:true,carry:['COST_STATEMENT','INVOICE']});
 const addEvaluation=await evaluate(add);
 const [[addResult]]=await query(`SELECT (SELECT COUNT(*) FROM ins.InvoiceSnapshot WHERE EvaluationRunId=@eid) Invoices,
  (SELECT Outcome FROM ins.EvaluationResult WHERE EvaluationRunId=@eid AND RuleCode='R4_3_AMOUNT') Outcome;`,
 {eid:addEvaluation.EvaluationRunId});
 const addDraft=await state(add);
 check([addResult,billView(addDraft)],[{Invoices:1,Outcome:'PASS'},expectedBill],
  'a page added later keeps the first page, the last-page total counts once, and duplicate invoice photos give one snapshot');

 // Preserve a second bill added after the first. Genuine invoices carry their own identity and amount.
 await query(`DECLARE @sid bigint=(SELECT TOP(1) s.SubmissionId FROM ins.ClaimSubmission s JOIN ins.Claim c ON c.ClaimId=s.ClaimId
   WHERE c.ClaimNumber=@number ORDER BY s.SubmissionNo DESC);
  UPDATE ef SET NormalizedValue=CASE WHEN ef.FieldCode='INVOICE_NUMBER' THEN 'EXTRA' ELSE '250000' END
  FROM ins.ExtractedField ef JOIN ins.ExtractionRun e ON e.ExtractionRunId=ef.ExtractionRunId
  WHERE e.DocumentFileId=(SELECT MAX(f.DocumentFileId) FROM ins.SubmissionDocument sd
   JOIN ins.DocumentFile f ON f.DocumentFileId=sd.DocumentFileId WHERE sd.SubmissionId=@sid AND f.DocumentTypeCode='INVOICE')
   AND ef.FieldCode IN('INVOICE_NUMBER','TOTAL_AMOUNT');
  UPDATE ins.Claim SET WorkflowStatus='MANUAL_REVIEW',SettlementStage=NULL WHERE ClaimNumber=@number;`,{number:add});
 const separate=await evaluate(add);
 const [[split]]=await query(`SELECT COUNT(*) Invoices,SUM(TotalAmount) Total FROM ins.InvoiceSnapshot WHERE EvaluationRunId=@eid;`,
  {eid:separate.EvaluationRunId});
 check(split,{Invoices:2,Total:2250000},'a separate supplement invoice remains active alongside the original');

 const totals=await fixture('TOTALS',{pages:2});
 const repeated=await evaluate(totals);
 const totalOutcome=async eid=>(await query(`SELECT Outcome FROM ins.EvaluationResult WHERE EvaluationRunId=@eid AND RuleCode='R4_3_AMOUNT';`,{eid}))[0][0].Outcome;
 check(await totalOutcome(repeated.EvaluationRunId),'PASS','a grand total repeated on both pages is counted once');
 await query(`UPDATE ef SET NormalizedValue='1000000' FROM ins.ExtractedField ef JOIN ins.ExtractionRun e ON e.ExtractionRunId=ef.ExtractionRunId
  WHERE ef.FieldCode='TOTAL_AMOUNT' AND e.DocumentFileId=(SELECT MIN(f.DocumentFileId) FROM ins.DocumentFile f
   JOIN ins.Claim c ON c.ClaimId=f.ClaimId WHERE c.ClaimNumber=@number AND f.DocumentTypeCode='COST_STATEMENT');`,{number:totals});
 check(await totalOutcome((await evaluate(totals)).EvaluationRunId),'UNKNOWN','conflicting statement totals require review');

 const recovery=await fixture('RECOVER');
 const original=(await confirm(recovery,line=>line.lineNo===2?'UNCERTAIN':line.suggestedCategory)).after;
 const first=await pay(recovery,{...tranche(original),requestInfoForDisputed:true});
 check([first.status,first.data.amount],[200,400000],'recovery case pays tranche 1 from the original decisions');
 const locks=original.lines.filter(line=>line.lineNo!==2).map(line=>({...line,locked:true}));
 await fixture('RECOVER',{version:2,invoice:'OTHER'});
 await query(`DECLARE @cid bigint=(SELECT ClaimId FROM ins.Claim WHERE ClaimNumber=@number);
  DECLARE @eid bigint=(SELECT MAX(EvaluationRunId) FROM ins.EvaluationRun WHERE ClaimId=@cid);
  INSERT ins.ClaimLineAssessment(ClaimId,DataVersion,[LineNo],Description,LineAmount,SuggestedCategory,Category,Reason)
   SELECT @cid,2,[LineNo]+delta,Description,LineAmount,SuggestedCategory,Category,Reason
   FROM ins.ClaimLineAssessment CROSS JOIN (VALUES(0),(3)) AS copies(delta) WHERE ClaimId=@cid AND DataVersion=1;
  INSERT ins.InvoiceSnapshot(EvaluationRunId,ClaimId,DocumentFileId,TemplateNumber,Series,InvoiceNumber,SellerTaxCode,TotalAmount)
   SELECT @eid,@cid,i.DocumentFileId,i.TemplateNumber,i.Series,i.InvoiceNumber,i.SellerTaxCode,i.TotalAmount
   FROM ins.InvoiceSnapshot i JOIN ins.EvaluationRun e ON e.EvaluationRunId=i.EvaluationRunId WHERE i.ClaimId=@cid AND e.DataVersion=1;
  UPDATE ins.EvaluationRun SET InputSnapshotJson=JSON_MODIFY(InputSnapshotJson,'$.billEvidenceVersion',NULL) WHERE EvaluationRunId=@eid;`,{number:recovery});
 const repaired=await state(recovery);
 check([repaired.lines.length,repaired.lines.filter(line=>line.locked),repaired.benefit.reasons.some(r=>r.includes('lỗi thời'))],
  [3,locks,true],'an already doubled v2 draft is reconciled to the paid decisions and its old evaluation is stale');
 check((await pay(recovery,tranche(repaired))).status,409,'a legacy doubled evaluation cannot authorize payment');
 const other=await evaluate(recovery);
 await approve(recovery,other.EvaluationRunId);
 const otherReady=(await confirm(recovery)).after;
 check([otherReady.invoiceTotal,(await pay(recovery,tranche(otherReady))).status,otherReady.benefit.reasons.some(r=>r.includes('không khớp'))],
  [2000000,409,true],'a fresh evaluation of a different invoice with the same amount cannot authorize tranche 2');

 await awaitSupplement(recovery);
 await fixture('RECOVER',{version:3,corrected:true});
 const v3=await evaluate(recovery);
 await approve(recovery,v3.EvaluationRunId);
 const before=await state(recovery);
 check([before.lines.filter(line=>line.locked),before.lines.filter(line=>!line.locked).map(line=>[line.description,line.lineAmount,line.confirmedBy])],
  [locks,[['Thuốc đã đối soát',550000,null],['Khoản không thuộc quyền lợi',650000,null]]],
  'v3 still uses the original paid decisions, and staff sees corrected disputed evidence');
 const unchanged=before.lines.filter(line=>line.locked).map(({locked,...line})=>line);
 const noop=await lines(recovery,{body:{...keys(before),lines:unchanged}});
 check([noop.status,noop.data.rowVersion],[200,before.rowVersion],'unchanged locked rows do not update the claim');
 const ready=await confirm(recovery,line=>line.locked?line.category:line.lineAmount===550000?'COVERED':'EXCLUDED');
 const second=await pay(recovery,tranche(ready.after));
 check([second.status,second.data.amount,second.data.workflowStatus,ready.after.lines.filter(line=>line.locked)],
  [200,440000,'PAID',locks],'corrected open evidence changes the real tranche 2 amount and paid decisions stay frozen');

 const noProof=await fixture('NO-PROOF');
 const initial=(await confirm(noProof,line=>line.lineNo===2?'UNCERTAIN':line.suggestedCategory)).after;
 check((await pay(noProof,tranche(initial))).status,200,'no-proof case begins with a successful tranche 1');
 const serviceDate=date=>query(`UPDATE s SET VisitDate=@date FROM ins.ClaimSubmission s
  JOIN ins.Claim c ON c.ClaimId=s.ClaimId WHERE c.ClaimNumber=@number;`,{number:noProof,date});
 await serviceDate('2025-10-15');
 const reevaluated=await evaluate(noProof);
 const paidReview=await state(noProof);
 const rejection={...keys(paidReview),evaluationId:reevaluated.EvaluationRunId,reason:'Kiểm thử từ chối',
  customerMessage:'Kiểm thử từ chối'};
 for(const action of ['REJECT_MANUAL','CONFIRM_REJECTION']){
  const refused=await request(claimPath(noProof,'/decision'),{body:{...rejection,action,requestId:crypto.randomUUID()}});
  check([refused.status,refused.data.error.includes('đã có khoản chi trả thành công')],[409,true],
   'a claim with a successful payment cannot be rejected after re-evaluation');
 }
 check([reevaluated.WorkflowStatus,Boolean(reevaluated.PrimaryIssueCode),(await ledger(noProof)).WorkflowStatus,(await ledger(noProof)).AttemptCount],
  ['MANUAL_REVIEW',true,'MANUAL_REVIEW',1],'a failing re-evaluation keeps the claim in review with its successful payment');
 await serviceDate('2026-10-15');
 await approve(noProof,(await evaluate(noProof)).EvaluationRunId);
 await query(`UPDATE ev SET DetailsJson=JSON_MODIFY(ev.DetailsJson,'$.billBasis',NULL) FROM ins.ClaimEvent ev
  JOIN ins.Claim c ON c.ClaimId=ev.ClaimId WHERE c.ClaimNumber=@number AND ev.EventType='TRANCHE_CONFIRMED';`,{number:noProof});
 const unverified=await state(noProof);
 check([unverified.benefit.reasons.some(r=>r.includes('không xác minh')), (await pay(noProof,tranche(unverified))).status],
  [true,409],'a paid version without verifiable original decisions is blocked for manual review');
}

async function ocrDraftRegression(){
 const number=await fixture('OCR-DRAFT');
 const initial=await state(number);
 const [edited,disputed,removed]=assessment(initial,line=>line.suggestedCategory);
 check((await lines(number,{body:{...keys(initial),lines:[
  {...edited,description:'Mô tả đã sửa',reason:'Đã kiểm tra chứng từ'},
  {...disputed,category:'UNCERTAIN',reason:'Cần kiểm tra khoản thuốc',confirm:false},
  {lineNo:removed.lineNo,remove:true},{...removed,lineNo:null,description:'Dòng thay thế nhập tay'},
 ]}})).status,200,'staff can save confirmed, unconfirmed and manually added rows');
 const original=await state(number);
 await query(`DECLARE @doc bigint=(SELECT f.DocumentFileId FROM ins.DocumentFile f JOIN ins.Claim c ON c.ClaimId=f.ClaimId
   WHERE c.ClaimNumber=@number AND f.DocumentTypeCode='COST_STATEMENT');
  DECLARE @old bigint=(SELECT MAX(ExtractionRunId) FROM ins.ExtractionRun WHERE DocumentFileId=@doc);
  INSERT ins.ExtractionRun(ClaimId,DocumentFileId,EngineType,EngineVersion,StatusCode,CompletedAt)
  SELECT ClaimId,DocumentFileId,EngineType,EngineVersion,'SUCCEEDED',SYSUTCDATETIME() FROM ins.ExtractionRun WHERE ExtractionRunId=@old;
  DECLARE @new bigint=SCOPE_IDENTITY();
  INSERT ins.ExtractedLineItem(ExtractionRunId,[LineNo],Description,Quantity,UnitPrice,LineAmount)
  SELECT @new,[LineNo],Description,Quantity,UnitPrice,LineAmount FROM ins.ExtractedLineItem WHERE ExtractionRunId=@old;`,{number});
 const identical=await state(number);
 check([identical.lines,identical.rowVersion],[original.lines,original.rowVersion],
  'an identical OCR rerun keeps edits, confirmations, manual rows and deletions');
 await query(`UPDATE i SET Quantity=3,LineAmount=1300000 FROM ins.ExtractedLineItem i
  WHERE i.[LineNo]=2 AND i.ExtractionRunId=(SELECT MAX(e.ExtractionRunId)
   FROM ins.ExtractionRun e JOIN ins.DocumentFile f ON f.DocumentFileId=e.DocumentFileId
   JOIN ins.Claim c ON c.ClaimId=e.ClaimId WHERE c.ClaimNumber=@number AND f.DocumentTypeCode='COST_STATEMENT');`,{number});
 const changed=await state(number);
 check([changed.lines,changed.reviewNotes.some(note=>note.includes('thay đổi dòng 2'))],[original.lines,true],
  'changed OCR evidence is flagged for review while existing staff edits remain visible');

 const manual=await fixture('MANUAL-DISPUTE');
 const draft=await state(manual);
 const [exam,drug,vitamin]=assessment(draft,line=>line.suggestedCategory);
 check((await lines(manual,{body:{...keys(draft),lines:[exam,vitamin,{lineNo:drug.lineNo,remove:true},
  {...drug,lineNo:null,description:'Khoản thuốc nhập tay',category:'UNCERTAIN'}]}})).status,200,'staff adds a disputed line by hand');
 const first=await pay(manual,{...tranche(await state(manual)),requestInfoForDisputed:true});
 check([first.status,first.data.amount,first.data.workflowStatus],[200,400000,'PENDING_INFO'],'first payment leaves the manual line disputed');
 await fixture('MANUAL-DISPUTE',{version:2});
 await query(`DELETE i FROM ins.ExtractedLineItem i JOIN ins.ExtractionRun e ON e.ExtractionRunId=i.ExtractionRunId
  JOIN ins.SubmissionDocument sd ON sd.DocumentFileId=e.DocumentFileId JOIN ins.ClaimSubmission s ON s.SubmissionId=sd.SubmissionId
  JOIN ins.Claim c ON c.ClaimId=s.ClaimId WHERE c.ClaimNumber=@number AND s.SubmissionNo=2 AND i.[LineNo]=2;`,{number:manual});
 const carried=await state(manual);
 check(carried.lines.filter(line=>!line.locked).map(line=>[line.description,line.lineAmount,line.confirmedBy]),
  [['Khoản thuốc nhập tay',1200000,null]],'a manual disputed line survives a supplement with no OCR match');
}

// The replacement link is honored even when the original is still linked for history.
async function supplementKeepsOldStatement(){
 const s=await fixture('SUPP');
 const v1=await confirm(s,line=>line.lineNo===2?'UNCERTAIN':line.suggestedCategory);
 const paid1=await pay(s,{...tranche(v1.after),requestInfoForDisputed:true,supplementMessage:'Gửi bảng kê mới.'});
 check([paid1.status,paid1.data.workflowStatus],[200,'PENDING_INFO'],'supplement case: tranche 1 paid and supplement opened');
 await fixture('SUPP',{version:2,carry:['COST_STATEMENT'],replace:['COST_STATEMENT']});
 const v2=await state(s);
 check([await typeCount(s,'COST_STATEMENT'),v2.version,billView(v2),sum(v2.lines),v2.invoiceTotal],[2,2,expectedBill,2000000,2000000],
  'old statement kept + new statement added: each bill line counted once and lines add up to the invoice');
 const ready=await confirm(s);
 const paid2=await pay(s,tranche(ready.after));
 check([ready.after.benefit.blocked,paid2.status,paid2.data.amount,paid2.data.workflowStatus],[false,200,600000,'PAID'],
  'supplement case: tranche 2 is allowed and pays the remaining benefit');

 // B2: after tranche 1, a re-shot statement read differently must not change the paid lines.
 const m=await fixture('MISREAD');
 const m1=await confirm(m,line=>line.lineNo===2?'UNCERTAIN':line.suggestedCategory);
 check((await pay(m,{...tranche(m1.after),requestInfoForDisputed:true,supplementMessage:'Gửi bảng kê.'})).status,200,'misread case: tranche 1 paid');
 await fixture('MISREAD',{version:2,carry:['COST_STATEMENT'],replace:['COST_STATEMENT'],misread:90000});
 const m2=await state(m);
 check([billView(m2),m2.lines.map(line=>line.locked),m2.lines.map(line=>line.confirmedBy!=null)],
  [expectedBill,[true,false,true],[true,false,true]],'re-read paid lines keep their tranche 1 values and disputed evidence stays open');

 // B1: paid lines cannot be edited or removed, in the same version or after a supplement.
 const lockedEdit=assessment(m2,line=>line.category).find(line=>line.lineNo===1);
 check((await lines(m,{body:{...keys(m2),lines:[{...lockedEdit,category:'EXCLUDED'}]}})).status,409,'paid line cannot be re-classified');
 check((await lines(m,{body:{...keys(m2),lines:[{...lockedEdit,lineAmount:1}]}})).status,409,'paid line amount cannot change');
 check((await lines(m,{body:{...keys(m2),lines:[{lineNo:1,remove:true}]}})).status,409,'paid line cannot be removed');
 const doubtful=assessment(m2,line=>line.category).find(line=>line.lineNo===2);
 check((await lines(m,{body:{...keys(m2),lines:[{...doubtful,category:'EXCLUDED'}]}})).status,200,'doubtful line can still be decided');

 const same=await fixture('LOCK');
 const l1=await confirm(same,line=>line.lineNo===2?'UNCERTAIN':line.suggestedCategory);
 const lp1=await pay(same,tranche(l1.after));
 check([lp1.status,lp1.data.workflowStatus],[200,'PAYMENT_SETTLEMENT'],'tranche 1 without supplement keeps the claim open');
 const lAfter=await state(same);
 check((await lines(same,{body:{...keys(lAfter),lines:[{...assessment(lAfter,line=>line.category)[0],category:'EXCLUDED'}]}})).status,409,
  'same version: paid line is locked after tranche 1');
 // Lower the policy cap after payment to prove a recalculated overpayment cannot close quietly.
 await query(`UPDATE ins.PolicyBenefit SET PerVisitLimit=300000 WHERE PolicyId=(SELECT PolicyId FROM ins.Claim WHERE ClaimNumber=@number);`,{number:same});
 const over=await state(same);
 const overPay=await pay(same,tranche(over));
 check([over.benefit.blocked,over.benefit.reasons.some(reason=>/thấp hơn số đã chi trả/.test(reason)),over.canPay,overPay.status,(await ledger(same)).WorkflowStatus],
  [true,true,false,409,'PAYMENT_SETTLEMENT'],'benefit below paid amount blocks tranche 2 with a clear message');
 await query(`UPDATE ins.PolicyBenefit SET PerVisitLimit=1000000 WHERE TreatmentType='OUTPATIENT' AND PolicyId=(SELECT PolicyId FROM ins.Claim WHERE ClaimNumber=@number);`,{number:same});

 // Fallback path: no cost statement, lines come from the invoice; the kept invoice must not double them.
 const inv=await fixture('SUPP-INV',{fallback:true});
 await awaitSupplement(inv);
 await fixture('SUPP-INV',{version:2,fallback:true,carry:['INVOICE'],replace:['INVOICE']});
 const invState=await state(inv);
 check([await typeCount(inv,'INVOICE'),billView(invState),sum(invState.lines)],[2,expectedBill,2000000],
  'invoice fallback: kept invoice + new invoice give each line once');
 const invReview=await evaluate(inv);
 const [[missingStatement]]=await query(`SELECT Outcome FROM ins.EvaluationResult
  WHERE EvaluationRunId=@eid AND RuleCode='R4_0';`,{eid:invReview.EvaluationRunId});
 check(missingStatement.Outcome,'FAIL','invoice fallback supplies a draft while the required statement rule still fails');

 // Legitimate multi-page statement: all pages of one submission count; a full re-send of both pages replaces both old pages.
 const pages=await fixture('PAGES',{pages:2});
 const pagesV1=await state(pages);
 check([await typeCount(pages,'COST_STATEMENT'),billView(pagesV1),sum(pagesV1.lines)],[2,expectedBill,2000000],
  'two-page statement: lines from both pages are used');
 await awaitSupplement(pages);
 await fixture('PAGES',{version:2,pages:2,carry:['COST_STATEMENT'],replace:['COST_STATEMENT']});
 const pagesV2=await state(pages);
 check([await typeCount(pages,'COST_STATEMENT'),billView(pagesV2),sum(pagesV2.lines)],[4,expectedBill,2000000],
  'two old pages kept + two new pages: only the new pages are read');

 // Rule engine on the same situation: R4_3_AMOUNT compares one invoice total with one statement total.
 for(const type of ['COST_STATEMENT','INVOICE']){
  const r=await fixture('SUPP-RULE-'+type.slice(0,4));
  await awaitSupplement(r);
  await fixture('SUPP-RULE-'+type.slice(0,4),{version:2,carry:[type],replace:[type]});
  await query("UPDATE ins.Claim SET WorkflowStatus='MANUAL_REVIEW',SettlementStage=NULL WHERE ClaimNumber=@number",{number:r});
  const evaluated=await request(claimPath(r,'/evaluate'),{body:{}});
  assert.equal(evaluated.status,200,JSON.stringify(evaluated.data));
  const [[result]]=await query(`SELECT TOP(1) e.EvaluationRunId,
   (SELECT Outcome FROM ins.EvaluationResult WHERE EvaluationRunId=e.EvaluationRunId AND RuleCode='R4_3_AMOUNT') Amount,
   (SELECT COUNT(*) FROM ins.InvoiceSnapshot WHERE EvaluationRunId=e.EvaluationRunId) Invoices,
   (SELECT SUM(TotalAmount) FROM ins.InvoiceSnapshot WHERE EvaluationRunId=e.EvaluationRunId) InvoiceTotal,
   (SELECT COUNT(*) FROM ins.EvaluationDocument WHERE EvaluationRunId=e.EvaluationRunId) Files
   FROM ins.EvaluationRun e JOIN ins.Claim c ON c.ClaimId=e.ClaimId WHERE c.ClaimNumber=@number ORDER BY e.EvaluationRunId DESC;`,{number:r});
  check([result.Amount,result.Invoices,result.InvoiceTotal,result.Files],['PASS',1,2000000,4],
   'rules with kept '+type+': amount check passes, invoice counted once, every file still recorded');
 }
}

async function round4Regressions(){
 // BUG-13: GET /lines must not write ClaimLineAssessment, BILL_DRAFT_PREPARED, or Claim.RowVer on read.
 const ro=await fixture('READONLY-GET');
 const [[beforeRo]]=await query(`SELECT RowVer,UpdatedAt,
  (SELECT COUNT(*) FROM ins.ClaimLineAssessment WHERE ClaimId=c.ClaimId) Lines,
  (SELECT COUNT(*) FROM ins.ClaimEvent WHERE ClaimId=c.ClaimId AND EventType='BILL_DRAFT_PREPARED') Events
  FROM ins.Claim c WHERE c.ClaimNumber=@number;`,{number:ro});
 const roState=await state(ro);
 const [[afterRo]]=await query(`SELECT RowVer,UpdatedAt,
  (SELECT COUNT(*) FROM ins.ClaimLineAssessment WHERE ClaimId=c.ClaimId) Lines,
  (SELECT COUNT(*) FROM ins.ClaimEvent WHERE ClaimId=c.ClaimId AND EventType='BILL_DRAFT_PREPARED') Events
  FROM ins.Claim c WHERE c.ClaimNumber=@number;`,{number:ro});
 check([roState.lines.length,afterRo.RowVer,afterRo.UpdatedAt,afterRo.Lines,afterRo.Events],
  [3,beforeRo.RowVer,beforeRo.UpdatedAt,0,0],'BUG-13 GET /lines on PAYMENT_SETTLEMENT performs zero DB writes');
 await query("UPDATE ins.Claim SET WorkflowStatus='REJECTED',SettlementStage=NULL WHERE ClaimNumber=@number",{number:ro});
 const [[beforeRej]]=await query('SELECT RowVer,UpdatedAt FROM ins.Claim WHERE ClaimNumber=@number',{number:ro});
 await state(ro);
 const [[afterRej]]=await query(`SELECT RowVer,UpdatedAt,
  (SELECT COUNT(*) FROM ins.ClaimLineAssessment WHERE ClaimId=c.ClaimId) Lines,
  (SELECT COUNT(*) FROM ins.ClaimEvent WHERE ClaimId=c.ClaimId AND EventType='BILL_DRAFT_PREPARED') Events
  FROM ins.Claim c WHERE c.ClaimNumber=@number;`,{number:ro});
 check([afterRej.RowVer,afterRej.UpdatedAt,afterRej.Lines,afterRej.Events],
  [beforeRej.RowVer,beforeRej.UpdatedAt,0,0],'BUG-13 GET /lines on REJECTED claim performs zero DB writes');

 // BUG-11 (F1 capped case): disputed line exists, but tranche 1 already pays 100% of per-visit cap (pending=0) -> closes as PAID.
 const capped=await fixture('CAP-CLOSE',{total:2500000});
 const capDraft=await state(capped);
 const capLines=assessment(capDraft,line=>line.lineNo===3?'UNCERTAIN':'COVERED');
 check((await lines(capped,{body:{...keys(capDraft),lines:capLines}})).status,200,'BUG-11 capped lines confirmed');
 const capPaid=await pay(capped,{...tranche(await state(capped)),requestInfoForDisputed:true,supplementMessage:'Không nên mở bổ sung'});
 check([capPaid.status,capPaid.data.amount,capPaid.data.workflowStatus,capPaid.data.supplementRequestId],
  [200,1000000,'PAID',null],'BUG-11 tranche 1 hitting full cap closes as PAID with no supplement');
 const ownerCap=(await request('/api/claims',{user:'owner'})).data.claims.find(c=>c.id===capped);
 const staffCap=(await request('/api/claims',{user:'reviewer'})).data.claims.find(c=>c.id===capped);
 check([ownerCap.workflowStatus,ownerCap.partialPayment,staffCap.partiallyPaid],['PAID',undefined,false],
  'BUG-11 neither customer nor staff sees partly-paid state after full-cap close');

 // BUG-10 (0 VND close at Tranche 1): all lines EXCLUDED closes directly as PAID at 0 VND with customer notice.
 const allEx=await fixture('ALL-EXCLUDED');
 const allExReady=await confirm(allEx,()=>'EXCLUDED');
 check([allExReady.after.canPay,allExReady.after.benefit.trancheAmount,allExReady.after.benefit.disputedCost],
  [true,0,0],'BUG-10 all-excluded claim is eligible for 0 VND tranche 1 close');
 const exClosed=await pay(allEx,tranche(allExReady.after));
 check([exClosed.status,exClosed.data.amount,exClosed.data.workflowStatus,exClosed.data.paymentAttemptId],
  [200,0,'PAID',null],'BUG-10 tranche 1 closes all-excluded claim at 0 VND');
 check(await ledger(allEx),{WorkflowStatus:'PAID',SettlementCount:0,AttemptCount:0,ZeroCloseCount:1},
  'BUG-10 zero tranche 1 writes no settlement or payment attempt');
 const [[exNotice]]=await query(`SELECT TOP(1) Body FROM ins.NotificationOutbox n JOIN ins.Claim c ON c.ClaimId=n.ClaimId
  WHERE c.ClaimNumber=@number ORDER BY n.NotificationId DESC;`,{number:allEx});
 check(exNotice.Body.includes('0 đồng'),true,'BUG-10 customer receives 0 VND closure notice');

 // BUG-09: INPATIENT payout must not consume OUTPATIENT annual limit for the same member/year.
 const inp=await fixture('INP-CAP',{policy:limited,treatment:'INPATIENT',serviceDate:'2027-06-15',total:2000000});
 const inpReady=await confirm(inp,()=>'COVERED');
 const inpPaid=await pay(inp,tranche(inpReady.after));
 check([inpPaid.status,inpPaid.data.amount,inpPaid.data.workflowStatus],[200,2000000,'PAID'],
  'BUG-09 inpatient claim pays 2M against inpatient annual limit');
 const outAfter=await fixture('OUT-AFTER-INP',{policy:limited,treatment:'OUTPATIENT',serviceDate:'2027-06-15'});
 const outReady=await confirm(outAfter);
 check(outReady.after.annualRemaining,500000,'BUG-09 outpatient annual remaining unaffected by 2M inpatient payout');
 const outPaid=await pay(outAfter,tranche(outReady.after));
 check([outPaid.status,outPaid.data.amount,outPaid.data.workflowStatus],[200,500000,'PAID'],
  'BUG-09 outpatient claim pays its remaining 500k annual cap');

 // BUG-12 (backend): after any payment, customer supplement cannot change payee/bank/treatment/dates.
 const lockFields=await fixture('LOCK-FIELDS');
 const lf1=await confirm(lockFields,line=>line.lineNo===2?'UNCERTAIN':line.suggestedCategory);
 check((await pay(lockFields,{...tranche(lf1.after),requestInfoForDisputed:true})).data.workflowStatus,'PENDING_INFO',
  'BUG-12 claim enters PENDING_INFO after tranche 1');
 const [lfUploads]=await query(`DECLARE @cid bigint=(SELECT ClaimId FROM ins.Claim WHERE ClaimNumber=@number);
  INSERT ins.PortalUpload(UploadId,UserId,DocumentTypeCode,OriginalFileName,StorageKey,MimeType,FileSizeBytes,Sha256,DocumentFileId)
  SELECT NEWID(),UploadedBy,DocumentTypeCode,OriginalFileName,StorageKey,MimeType,FileSizeBytes,Sha256,DocumentFileId
  FROM ins.DocumentFile WHERE ClaimId=@cid;
  SELECT CONVERT(varchar(36),UploadId) UploadId,UserId FROM ins.PortalUpload WHERE DocumentFileId IN(SELECT DocumentFileId FROM ins.DocumentFile WHERE ClaimId=@cid);`,
  {number:lockFields});
 const lfCustomer={id:lfUploads[0].UserId,role:'CUSTOMER'};
 const baseForm={policy:full,member:full,treatment:'OUTPATIENT',visitDate:'2026-10-15',
  hospital:'Cơ sở thử nghiệm',province:'Hà Nội',diagnosis:'Bổ sung sau đợt 1',
  payee:accounts.owner.name,bank:'MOCK',bankAccount:'00001'};
 const lfBody=overrides=>({existingId:lockFields,version:1,requestId:crypto.randomUUID(),
  fileIds:lfUploads.map(u=>u.UploadId),form:{...baseForm,...overrides}});
 for(const [label,overrides] of [
  ['payee',{payee:'Người nhận khác'}],
  ['bank',{bank:'Ngân hàng khác'}],
  ['bankAccount',{bankAccount:'99999'}],
  ['visitDate',{visitDate:'2026-10-14'}],
  ['treatment',{treatment:'INPATIENT',admissionDate:'2026-10-15',dischargeDate:'2026-10-15'}],
 ]){
  await assert.rejects(submit(lfCustomer,lfBody(overrides)),{status:409,message:/không thể thay đổi/},
   'BUG-12 changing '+label+' after payment rejected');
  checks++;
 }
 check(await submit(lfCustomer,lfBody({})),lockFields,'BUG-12 supplement keeping locked fields unchanged succeeds');
}

async function cleanup(){
 await query(`SET XACT_ABORT ON; BEGIN TRANSACTION;
 SELECT UserId,PersonId INTO #users FROM ins.AppUser WHERE Username IN(@reviewer,@owner,@outsider);
 SELECT ClaimId INTO #claims FROM ins.Claim WHERE CustomerUserId IN(SELECT UserId FROM #users)
  AND ClaimNumber LIKE @claimPrefix+'%';
 SELECT PolicyId INTO #policies FROM ins.Policy WHERE PolicyNumber IN(@full,@limited) AND OwnerUserId IN(SELECT UserId FROM #users);
 SELECT EvaluationRunId INTO #eval FROM ins.EvaluationRun WHERE ClaimId IN(SELECT ClaimId FROM #claims);
 SELECT InvoiceSnapshotId INTO #invoices FROM ins.InvoiceSnapshot WHERE ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE ins.DuplicateMatch WHERE InvoiceSnapshotId IN(SELECT InvoiceSnapshotId FROM #invoices);
 DELETE ins.TaxVerification WHERE InvoiceSnapshotId IN(SELECT InvoiceSnapshotId FROM #invoices);
 DELETE ins.InvoiceSnapshot WHERE InvoiceSnapshotId IN(SELECT InvoiceSnapshotId FROM #invoices);
 DELETE ins.ComparisonResult WHERE EvaluationRunId IN(SELECT EvaluationRunId FROM #eval);
 DELETE ins.EvaluationResult WHERE EvaluationRunId IN(SELECT EvaluationRunId FROM #eval);
 DELETE ins.EvaluationDocument WHERE EvaluationRunId IN(SELECT EvaluationRunId FROM #eval);
 DELETE ins.PaymentAttempt WHERE ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE ins.Settlement WHERE ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE i FROM ins.SupplementItem i JOIN ins.SupplementRequest r ON r.SupplementRequestId=i.SupplementRequestId WHERE r.ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE ins.SupplementRequest WHERE ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE ins.StaffDecision WHERE ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE ins.EvaluationRun WHERE EvaluationRunId IN(SELECT EvaluationRunId FROM #eval);
 DELETE ins.ClaimLineAssessment WHERE ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE ins.NotificationOutbox WHERE ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE ins.ClaimEvent WHERE ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE f FROM ins.ExtractedField f JOIN ins.ExtractionRun r ON r.ExtractionRunId=f.ExtractionRunId WHERE r.ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE i FROM ins.ExtractedLineItem i JOIN ins.ExtractionRun r ON r.ExtractionRunId=i.ExtractionRunId WHERE r.ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE ins.ExtractionRun WHERE ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE ins.OcrJob WHERE ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE ins.SubmissionDocument WHERE ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE ins.PortalUpload WHERE UserId IN(SELECT UserId FROM #users);
 DELETE ins.DocumentFile WHERE ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE ins.ClaimSubmission WHERE ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE ins.Claim WHERE ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE ins.MockTaxInvoice WHERE SellerTaxCode=@tax;
 DELETE ins.PolicyBenefit WHERE PolicyId IN(SELECT PolicyId FROM #policies);
 DELETE ins.PolicyStatusPeriod WHERE PolicyId IN(SELECT PolicyId FROM #policies);
 DELETE ins.PolicyMember WHERE PolicyId IN(SELECT PolicyId FROM #policies);
 DELETE ins.Policy WHERE PolicyId IN(SELECT PolicyId FROM #policies);
 DELETE ins.WebSession WHERE UserId IN(SELECT UserId FROM #users);
 DELETE ins.AppUser WHERE UserId IN(SELECT UserId FROM #users);
 DELETE ins.Person WHERE PersonId IN(SELECT PersonId FROM #users);
 COMMIT;`,{reviewer:accounts.reviewer.name,owner:accounts.owner.name,outsider:accounts.outsider.name,full,limited,tax:prefix,claimPrefix:'CLM-'+prefix+'-'});
}

async function main(){
 try{await run();}
 finally{await cleanup();}
 console.log('PASS: '+checks+' settlement checks');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
