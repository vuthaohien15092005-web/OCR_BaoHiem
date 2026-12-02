'use strict';

// Run against the local dev server and SQL database after migration 15.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {query}=require('./db');

const base='http://127.0.0.1:4173';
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
 quantity:line.quantity,unitPrice:line.unitPrice,lineAmount:line.lineAmount,category:decide(line),reason:'Đối soát chứng từ thử nghiệm'}));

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
 SELECT PolicyId,'OUTPATIENT',20,1000000,CASE WHEN PolicyNumber=@limited THEN 1500000 ELSE 20000000 END
 FROM ins.Policy WHERE PolicyNumber IN(@full,@limited);
 INSERT ins.PolicyStatusPeriod(PolicyId,StatusCode,ValidFrom,ValidTo)
 SELECT PolicyId,'ACTIVE',EffectiveDate,ExpiryDate FROM ins.Policy WHERE PolicyNumber IN(@full,@limited);
 COMMIT;`,{accountsJson:JSON.stringify(fixtureAccounts),owner:accounts.owner.name,full,limited});
}

async function fixture(label,{invoice=label,policy=full,version=1,ruleFail=false,fallback=false,total=2000000,serviceDate='2026-10-15'}={}){
 const number='CLM-'+prefix+'-'+label;
 const documents=[
  {type:'INVOICE',fields:{TEMPLATE_NUMBER:'01',SERIES:'AA/26E',INVOICE_NUMBER:invoice,SELLER_TAX_CODE:prefix,
   TOTAL_AMOUNT:String(total),PATIENT_NAME:accounts.owner.name,INVOICE_DATE:serviceDate}},
  ...(!fallback?[{type:'COST_STATEMENT',fields:{TOTAL_AMOUNT:String(total),PATIENT_NAME:accounts.owner.name}}]:[]),
  {type:'PRESCRIPTION',fields:{}},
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
  TreatmentType,VisitDate,HospitalName,Province,DiagnosisText,ClaimAmount,PayeeName,BankCode,BankName,BankAccountNumber,SubmittedBy)
 VALUES(@cid,@version,@version,@policy,@policy,@owner,'OUTPATIENT',@serviceDate,N'Cơ sở thử nghiệm',N'Hà Nội',
  N'Hồ sơ thử nghiệm chi trả',@total,@owner,'OTHER','MOCK','00001',@uid);
 SET @sid=SCOPE_IDENTITY();
 IF @version>1 UPDATE ins.SupplementRequest SET StatusCode='RESPONDED',ResponseSubmissionId=@sid,RespondedAt=SYSUTCDATETIME()
  WHERE ClaimId=@cid AND StatusCode='OPEN';
 INSERT ins.EvaluationRun(ClaimId,SubmissionId,DataVersion,RuleSetId,StatusCode,AutoRoute,InputSnapshotJson,TriggeredBy,CompletedAt)
 VALUES(@cid,@sid,@version,@rule,'COMPLETED','MANUAL_REVIEW',N'{"mode":"AUTOMATED_RULES","automatedRulesExecuted":true}',@actor,SYSUTCDATETIME());
 SET @eid=SCOPE_IDENTITY();
 INSERT ins.EvaluationResult(EvaluationRunId,RuleSetId,RuleCode,Outcome)
 SELECT @eid,@rule,RuleCode,CASE WHEN @ruleFail=1 AND RuleCode='R4_1' THEN 'FAIL' ELSE 'PASS' END
 FROM ins.RuleDefinition WHERE RuleSetId=@rule;
 DECLARE @type varchar(30),@storage varchar(100),@fields nvarchar(max),@doc bigint,@run bigint;
 DECLARE docs CURSOR LOCAL FAST_FORWARD FOR
  SELECT type,storage,fields FROM OPENJSON(@docs) WITH(type varchar(30),storage varchar(100),fields nvarchar(max) AS JSON);
 OPEN docs; FETCH NEXT FROM docs INTO @type,@storage,@fields;
 WHILE @@FETCH_STATUS=0 BEGIN
  INSERT ins.DocumentFile(ClaimId,DocumentTypeCode,OriginalFileName,StorageKey,MimeType,FileSizeBytes,Sha256,UploadedBy)
  VALUES(@cid,@type,@storage,@storage,'image/png',1,HASHBYTES('SHA2_256',@storage),@uid);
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
  IF @type=CASE WHEN @fallback=1 THEN 'INVOICE' ELSE 'COST_STATEMENT' END
   INSERT ins.ExtractedLineItem(ExtractionRunId,[LineNo],Description,Quantity,UnitPrice,LineAmount)
   VALUES(@run,1,N'Khám bệnh',1,500000,500000),
    (@run,2,N'Thuốc cần đối soát',2,600000,1200000),
    (@run,3,N'Vitamin',1,CONVERT(decimal(19,2),@total)-1700000,CONVERT(decimal(19,2),@total)-1700000);
  FETCH NEXT FROM docs INTO @type,@storage,@fields;
 END;
 CLOSE docs; DEALLOCATE docs;
 INSERT ins.StaffDecision(ClaimId,EvaluationRunId,ActionCode,Reason,DecidedBy)
 VALUES(@cid,@eid,'APPROVE_CONDITIONS',N'Điều kiện của bộ dữ liệu kiểm thử',@actor);
 COMMIT;`,{number,invoice,policy,version,ruleFail:ruleFail?1:0,fallback:fallback?1:0,total,serviceDate,
  tax:prefix,docs:JSON.stringify(documents),owner:accounts.owner.name,reviewer:accounts.reviewer.name});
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
 check([next.before.version,next.before.lines.every(line=>line.confirmedBy==null)],[2,true],'supplement starts a new line version');
 const second=await pay(a,tranche(next.after));
 check([second.status,second.data.amount,second.data.workflowStatus],[200,600000,'PAID'],'E3.2 remaining benefit paid after supplement');
 check([paid1.data.amount+second.data.amount,(await ledger(a)).AttemptCount],[next.after.benefit.benefit,2],'E3.2 combined amount capped at entitlement');

 const failed=await fixture('FAIL',{ruleFail:true});
 const blocked=await confirm(failed);
 check([blocked.after.benefit.blocked,(await pay(failed,tranche(blocked.after))).status],[true,409],'E2.5 claim rule failure blocks payment');
 const failedLedger=await ledger(failed);
 check([failedLedger.SettlementCount,failedLedger.AttemptCount],[0,0],'E2.5 no settlement or attempt');

 const zero=await fixture('ZERO',{fallback:true});
 const zeroReady=await confirm(zero);
 check(zeroReady.before.lines.length,3,'invoice OCR is used when the cost statement is absent');
 const replacement=assessment(zeroReady.after,line=>line.category).find(line=>line.lineNo===3);
 const changed=await lines(zero,{body:{...keys(zeroReady.after),lines:[
  {lineNo:replacement.lineNo,remove:true},{...replacement,lineNo:null},
 ]}});
 const edited=await state(zero);
 check([changed.status,edited.lines.map(line=>line.lineNo),edited.benefit.benefit],[200,[1,2,4],1000000],
  'staff can remove an OCR draft row and add a manual replacement');
 const parallel=await Promise.all([pay(zero,tranche(edited)),pay(zero,tranche(edited))]);
 check(parallel.map(r=>r.status).sort(),[200,409],'E3.5 parallel requests with different IDs pay once');
 const close=tranche(await state(zero));
 const closed=await pay(zero,close);
 check([closed.status,closed.data.amount,closed.data.paymentAttemptId,closed.data.workflowStatus],[200,0,null,'PAID'],'E3.6 zero balance closes');
 check((await pay(zero,close)).data.replayed,true,'zero-balance closure is also idempotent');
 check(await ledger(zero),{WorkflowStatus:'PAID',SettlementCount:1,AttemptCount:1,ZeroCloseCount:1},'E3.6 no zero payment or settlement');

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
 DELETE ins.OcrJob WHERE ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE f FROM ins.ExtractedField f JOIN ins.ExtractionRun r ON r.ExtractionRunId=f.ExtractionRunId WHERE r.ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE i FROM ins.ExtractedLineItem i JOIN ins.ExtractionRun r ON r.ExtractionRunId=i.ExtractionRunId WHERE r.ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE ins.ExtractionRun WHERE ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE ins.SubmissionDocument WHERE ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE ins.DocumentFile WHERE ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE ins.ClaimSubmission WHERE ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE ins.Claim WHERE ClaimId IN(SELECT ClaimId FROM #claims);
 DELETE ins.PolicyBenefit WHERE PolicyId IN(SELECT PolicyId FROM #policies);
 DELETE ins.PolicyStatusPeriod WHERE PolicyId IN(SELECT PolicyId FROM #policies);
 DELETE ins.PolicyMember WHERE PolicyId IN(SELECT PolicyId FROM #policies);
 DELETE ins.Policy WHERE PolicyId IN(SELECT PolicyId FROM #policies);
 DELETE ins.WebSession WHERE UserId IN(SELECT UserId FROM #users);
 DELETE ins.AppUser WHERE UserId IN(SELECT UserId FROM #users);
 DELETE ins.Person WHERE PersonId IN(SELECT PersonId FROM #users);
 COMMIT;`,{reviewer:accounts.reviewer.name,owner:accounts.owner.name,outsider:accounts.outsider.name,full,limited,claimPrefix:'CLM-'+prefix+'-'});
}

async function main(){
 try{await run();}
 finally{await cleanup();}
 console.log('PASS: '+checks+' settlement checks');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
