'use strict';

const crypto=require('node:crypto');
const {transaction}=require('./db');
const {fail,staff,uuid}=require('./claims');
const {classifyLine,computeBenefit}=require('./benefit');
const {otherInvoices,matchingInvoice,billEvidenceVersion}=require('./rules');
const {invoiceIdentity}=require('./rule-logic');
const {loadLines,persistDraft,snapshotLine}=require('./bill-draft');
const conflict=message=>fail(message,409);
const vnd=value=>Number.isSafeInteger(value)&&value>=0;
const fmtVnd=v=>String(v??'').replace(/\B(?=(\d{3})+(?!\d))/g,'.');

function text(value,max){
 if(typeof value!=='string'||value.trim().length>max)fail('Nội dung không hợp lệ hoặc vượt độ dài cho phép.');
 return value.trim();
}

function validateWrite(body){
 if(!body||!uuid(body.requestId)||!Number.isInteger(body.version)||body.version<1||body.version>2147483647)
  fail('Mã yêu cầu hoặc phiên bản dữ liệu không hợp lệ.');
 const row=typeof body.rowVersion==='string'?Buffer.from(body.rowVersion,'base64'):Buffer.alloc(0);
 if(row.length!==8||row.toString('base64')!==body.rowVersion)fail('Thiếu phiên bản trạng thái hồ sơ. Hãy tải lại dữ liệu.');
 return {request:body.requestId.toLowerCase(),version:body.version,rowVersion:body.rowVersion};
}

function numeric(value,scale,max,required=false){
 if(value==null&&!required)return null;
 if(typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=max&&
    new RegExp(scale?'^\\d+(?:\\.\\d{1,'+scale+'})?$':'^\\d+$').test(String(value)))return value;
 fail('Số lượng, đơn giá hoặc thành tiền không hợp lệ. Thành tiền phải là số nguyên VND.');
}

function validateLines(body){
 if(!Array.isArray(body.lines)||!body.lines.length||body.lines.length>500)fail('Cần gửi từ 1 đến 500 dòng.');
 const used=new Set();
 return body.lines.map(line=>{
  if(!line||typeof line!=='object'||Array.isArray(line))fail('Dòng chi phí không hợp lệ.');
  const lineNo=line.lineNo??null;
  if(lineNo!==null&&(!Number.isInteger(lineNo)||lineNo<1||lineNo>2147483647||used.has(lineNo)))fail('Số dòng không hợp lệ hoặc bị lặp.');
  if(lineNo!==null)used.add(lineNo);
  if(line.remove===true){
   if(lineNo===null)fail('Cần chỉ định dòng cần xóa.');
   return {lineNo,remove:true};
  }
  const confirm=line.confirm??true;
  if(typeof confirm!=='boolean'||!['COVERED','EXCLUDED','UNCERTAIN'].includes(line.category))fail('Phân loại hoặc trạng thái xác nhận không hợp lệ.');
  const description=text(line.description??'',1000);
  if(confirm&&!description&&line.category!=='UNCERTAIN')fail('Nhập mô tả cho dòng cần xác nhận.');
  const reason=text(line.reason??'',1000);
  if(confirm&&!reason)fail('Nhập lý do cho dòng cần xác nhận.');
  return {
   lineNo,description,category:line.category,reason,confirm,
   quantity:numeric(line.quantity,4,1e12),unitPrice:numeric(line.unitPrice,2,Number.MAX_SAFE_INTEGER),
   lineAmount:numeric(line.lineAmount,0,Number.MAX_SAFE_INTEGER,confirm),
  };
 });
}

async function withClaim(user,number,operation,write,work){
 if(!staff(user))fail('Chỉ nhân viên được xử lý chi trả.',403);
 return transaction(async run=>{
  const params={actor:user.id,number,...write?.keys};
  await run(`DECLARE @lock int;
   EXEC @lock=sys.sp_getapplock @Resource='CLAIMDESK_RULES',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;
   IF @lock<0 THROW 52700,'Settlement busy',1;`);
  const [[actor],[claim]]=await run(`SELECT UserId FROM ins.AppUser
   WHERE UserId=@actor AND IsEnabled=1 AND RoleCode IN('STAFF','ASSESSOR','FINANCE','ADMIN');
   SELECT ClaimId,WorkflowStatus,CurrentDataVersion,RowVer FROM ins.Claim WITH(UPDLOCK,HOLDLOCK) WHERE ClaimNumber=@number;`,params);
  if(!actor)fail('Tài khoản không có quyền xử lý chi trả.',403);
  if(!claim)fail('Không tìm thấy hồ sơ.',404);
  params.cid=claim.ClaimId;
  if(write){
   const hash=crypto.createHash('sha256').update(JSON.stringify({operation,...write.keys,...write.payload})).digest('hex');
   const [[record],[attempt]]=await run(`SELECT ClaimId,ActorUserId,DetailsJson FROM ins.ClaimEvent
    WHERE EventType IN('LINES_CONFIRMED','TRANCHE_CONFIRMED') AND JSON_VALUE(DetailsJson,'$.requestId')=@request;
    SELECT PaymentAttemptId FROM ins.PaymentAttempt WHERE IdempotencyKey=@request;`,params);
   if(record){
    const {payloadHash,result}=JSON.parse(record.DetailsJson);
    if(record.ClaimId!==claim.ClaimId||record.ActorUserId!==actor.UserId||payloadHash!==hash)
     conflict('Mã thao tác đã được dùng với nội dung khác.');
    return {...result,replayed:true};
   }
   if(attempt)conflict('Mã thao tác đã được dùng để chi trả.');
   if(claim.CurrentDataVersion!==write.keys.version||claim.RowVer!==write.keys.rowVersion)
    conflict('Hồ sơ vừa thay đổi. Hãy tải lại dữ liệu.');
   if(claim.WorkflowStatus!=='PAYMENT_SETTLEMENT')conflict('Hồ sơ chưa ở trạng thái Chờ chi trả.');
   params.hash=hash;
  }
  params.version=claim.CurrentDataVersion;
  return work(run,params,claim);
 }).catch(error=>{
  if(/Settlement busy|was deadlocked|SQL transaction timed out/i.test(error.message))
   conflict('Hồ sơ đang được xử lý. Hãy thử lại.');
  if(/settlement staff account|payment staff account/i.test(error.message))
   fail('Thủ tục chi trả chưa cấp quyền cho tài khoản. Cần áp dụng lại migration 15.',403);
  if(/Cannot change settlement|not awaiting settlement|already successful|Condition approval is required|must succeed/i.test(error.message))
   conflict('Hồ sơ chưa đủ điều kiện ghi chi trả hoặc đợt này đã hoàn tất.');
  throw error;
 });
}

async function loadCalculation(run,params){
 const [[config],rules,invoices]=await run(`DECLARE @eid bigint,@sid bigint,@set int,@current bit=0,@duplicate bit=0,@paidEvaluation bigint;
  SELECT TOP(1) @eid=EvaluationRunId,@sid=SubmissionId,@set=RuleSetId
   FROM ins.EvaluationRun WHERE ClaimId=@cid AND DataVersion=@version ORDER BY EvaluationRunId DESC;
  SELECT @paidEvaluation=d.EvaluationRunId FROM ins.PaymentAttempt a
  JOIN ins.Settlement st ON st.SettlementId=a.SettlementId
  JOIN ins.StaffDecision d ON d.StaffDecisionId=st.ConditionDecisionId
  WHERE a.ClaimId=@cid AND a.TrancheNo=1 AND a.StatusCode='SUCCEEDED';
  IF EXISTS(SELECT 1 FROM ins.EvaluationRun WHERE EvaluationRunId=@eid AND StatusCode='COMPLETED'
    AND JSON_VALUE(InputSnapshotJson,'$.automatedRulesExecuted')='true'
    AND JSON_VALUE(InputSnapshotJson,'$.billEvidenceVersion')=@billVersion)
   AND EXISTS(SELECT 1 FROM ins.EvaluationResult WHERE EvaluationRunId=@eid)
   AND NOT EXISTS(SELECT 1 FROM ins.RuleDefinition d WHERE d.RuleSetId=@set
    AND NOT EXISTS(SELECT 1 FROM ins.EvaluationResult r WHERE r.EvaluationRunId=@eid AND r.RuleCode=d.RuleCode))
   AND NOT EXISTS(SELECT 1 FROM ins.OcrJob WHERE SubmissionId=@sid AND StatusCode IN('QUEUED','RUNNING'))
   AND NOT EXISTS(SELECT 1 FROM ins.SubmissionDocument sd
    OUTER APPLY(SELECT TOP(1) ExtractionRunId FROM ins.ExtractionRun WHERE DocumentFileId=sd.DocumentFileId ORDER BY ExtractionRunId DESC)x
    LEFT JOIN ins.EvaluationDocument ed ON ed.EvaluationRunId=@eid AND ed.DocumentFileId=sd.DocumentFileId
    WHERE sd.SubmissionId=@sid AND (ed.DocumentFileId IS NULL OR ISNULL(ed.ExtractionRunId,0)<>ISNULL(x.ExtractionRunId,0)))
   AND NOT EXISTS(SELECT 1 FROM ins.FieldCorrection fc JOIN ins.ExtractedField ef ON ef.ExtractedFieldId=fc.ExtractedFieldId
    JOIN ins.EvaluationDocument ed ON ed.ExtractionRunId=ef.ExtractionRunId
    JOIN ins.EvaluationRun e ON e.EvaluationRunId=ed.EvaluationRunId WHERE ed.EvaluationRunId=@eid AND fc.ChangedAt>e.StartedAt)
   SET @current=1;
  IF @current=1 AND EXISTS(SELECT 1 FROM ins.InvoiceSnapshot i JOIN (`+otherInvoices+`)o ON `+matchingInvoice+`
    WHERE i.EvaluationRunId=@eid AND o.WorkflowStatus='PAID') SET @duplicate=1;
  SELECT @eid EvaluationId,@current EvaluationCurrent,@duplicate Duplicate,@paidEvaluation PaidEvaluationId,
   (SELECT JSON_VALUE(InputSnapshotJson,'$.billIssue') FROM ins.EvaluationRun WHERE EvaluationRunId=@eid) BillIssue,
   approval.EvaluationRunId ApprovalEvaluationId,approvalEvent.DetailsJson ApprovalDetailsJson,
   CASE WHEN invoice.TotalCount=invoice.AmountCount THEN invoice.Total END InvoiceTotal,
   b.CoPayPercent,FLOOR(b.PerVisitLimit) PerVisitLimit,FLOOR(b.AnnualLimit) AnnualLimit,
   COALESCE(own.Paid,0) PaidSoFar,COALESCE(own.TrancheOne,0) TrancheOnePaid,COALESCE(own.SuccessCount,0) SuccessCount,
   COALESCE(used.Paid,0) AnnualUsed,COALESCE(used.PaidOnClaim,0) PaidOnClaimThisYear
  FROM ins.Claim c JOIN ins.Policy p ON p.PolicyId=c.PolicyId
  OUTER APPLY(SELECT TOP(1) StaffDecisionId,EvaluationRunId FROM ins.StaffDecision
   WHERE ClaimId=c.ClaimId AND ActionCode='APPROVE_CONDITIONS' ORDER BY StaffDecisionId DESC)approval
  OUTER APPLY(SELECT TOP(1) DetailsJson FROM ins.ClaimEvent
   WHERE ClaimId=c.ClaimId AND EventType='STAFF_APPROVED_CONDITIONS' AND ReferenceType='StaffDecision'
    AND ReferenceId=approval.StaffDecisionId ORDER BY ClaimEventId DESC)approvalEvent
  CROSS APPLY(SELECT TOP(1) VisitDate,AdmissionDate,TreatmentType FROM ins.ClaimSubmission
   WHERE ClaimId=c.ClaimId AND DataVersion=@version ORDER BY SubmissionNo DESC)s
  LEFT JOIN ins.PolicyBenefit b ON b.PolicyId=c.PolicyId AND b.TreatmentType=s.TreatmentType
  CROSS APPLY(SELECT COALESCE(s.VisitDate,s.AdmissionDate) ServiceDate)v
  CROSS APPLY(SELECT DATEDIFF(year,p.EffectiveDate,v.ServiceDate)-
   CASE WHEN DATEADD(year,DATEDIFF(year,p.EffectiveDate,v.ServiceDate),p.EffectiveDate)>v.ServiceDate THEN 1 ELSE 0 END YearOffset)y
  OUTER APPLY(SELECT SUM(TotalAmount) Total,COUNT(*) TotalCount,COUNT(TotalAmount) AmountCount
   FROM ins.InvoiceSnapshot WHERE EvaluationRunId=@eid)invoice
  OUTER APPLY(SELECT SUM(st.ApprovedAmount) Paid,SUM(CASE WHEN a.TrancheNo=1 THEN st.ApprovedAmount ELSE 0 END) TrancheOne,COUNT(*) SuccessCount
   FROM ins.PaymentAttempt a JOIN ins.Settlement st ON st.SettlementId=a.SettlementId
   WHERE a.ClaimId=c.ClaimId AND a.StatusCode='SUCCEEDED')own
  OUTER APPLY(SELECT SUM(st.ApprovedAmount) Paid,SUM(CASE WHEN a.ClaimId=@cid THEN st.ApprovedAmount ELSE 0 END) PaidOnClaim
   FROM ins.Claim memberClaim JOIN ins.PaymentAttempt a ON a.ClaimId=memberClaim.ClaimId AND a.StatusCode='SUCCEEDED'
   JOIN ins.Settlement st ON st.SettlementId=a.SettlementId JOIN ins.StaffDecision d ON d.StaffDecisionId=st.ConditionDecisionId
   JOIN ins.EvaluationRun e ON e.EvaluationRunId=d.EvaluationRunId JOIN ins.ClaimSubmission service ON service.SubmissionId=e.SubmissionId
   WHERE memberClaim.PolicyMemberId=c.PolicyMemberId
    AND service.TreatmentType=s.TreatmentType
    AND COALESCE(service.VisitDate,service.AdmissionDate)>=DATEADD(year,y.YearOffset,p.EffectiveDate)
    AND COALESCE(service.VisitDate,service.AdmissionDate)<DATEADD(year,y.YearOffset+1,p.EffectiveDate))used
  WHERE c.ClaimId=@cid;
  SELECT r.RuleCode,r.Outcome,d.FailureRoute FROM ins.EvaluationResult r
   JOIN ins.RuleDefinition d ON d.RuleSetId=r.RuleSetId AND d.RuleCode=r.RuleCode
   WHERE r.EvaluationRunId=@eid AND r.Outcome IN('FAIL','UNKNOWN','ERROR') ORDER BY r.RuleCode;
  SELECT EvaluationRunId,TemplateNumber,Series,InvoiceNumber,SellerTaxCode FROM ins.InvoiceSnapshot
   WHERE EvaluationRunId IN(@eid,@paidEvaluation);`,{...params,billVersion:billEvidenceVersion});
 if(config){
  config.FlaggedRules=rules;
  const identities=id=>invoices.filter(i=>i.EvaluationRunId===id).map(invoiceIdentity);
  const current=identities(config.EvaluationId),paid=identities(config.PaidEvaluationId);
  config.InvoiceMismatch=config.PaidEvaluationId!=null&&(!paid.length||paid.includes(null)||current.includes(null)||
   new Set(current).size!==new Set(paid).size||paid.some(id=>!current.includes(id)));
 }
 return config;
}

function warningsAcknowledged(detailsJson,evaluationId){
 try{
  const details=JSON.parse(detailsJson);
  return details?.acknowledgeWarnings===true&&details.evaluationId===evaluationId;
 }catch{
  return false;
 }
}

function summarize(draft,config){
 const {lines}=draft;
 const {EvaluationCurrent,EvaluationId,ApprovalEvaluationId,ApprovalDetailsJson,FlaggedRules,Duplicate,
  InvoiceTotal,CoPayPercent,PerVisitLimit,AnnualLimit,AnnualUsed,PaidOnClaimThisYear,PaidSoFar}=config;
 const reasons=[draft.issue,config.BillIssue].filter(Boolean);
 if(config.InvoiceMismatch)reasons.push('Hóa đơn hiện tại không khớp với hóa đơn đã dùng để chi trả đợt 1. Cần đối chiếu lại chứng từ.');
 if(draft.ambiguous&&(!lines.some(line=>!line.Locked)||lines.some(line=>!line.Locked&&!line.ConfirmedBy)))
  reasons.push('Chưa ghép được các dòng giữa hai lần gửi. Hãy đối chiếu các dòng mới với quyết định đã khóa rồi xác nhận hoặc xóa dòng trùng.');
 const approved=EvaluationId!=null&&ApprovalEvaluationId===EvaluationId;
 const acknowledged=approved&&warningsAcknowledged(ApprovalDetailsJson,EvaluationId);
 if(!EvaluationCurrent)reasons.push('Kết quả đối chiếu chưa hoàn tất hoặc đã lỗi thời. Hãy chạy lại Đối chiếu quy tắc.');
 for(const {RuleCode,Outcome,FailureRoute} of FlaggedRules){
  if(['AUTO_REJECTED','PENDING_INFO'].includes(FailureRoute)&&Outcome!=='UNKNOWN')
   reasons.push(`Rule ${RuleCode} đang chặn chi trả — cần xử lý kết quả đối chiếu.`);
  else if(!acknowledged)
   reasons.push(`Rule ${RuleCode} chưa xác minh — cần duyệt lại với xác nhận cảnh báo.`);
 }
 if(Duplicate)reasons.push('Rule R4_1 — Hóa đơn trùng hồ sơ đã chi trả.');
 if(!approved&&!reasons.length)reasons.push('Cần phê duyệt điều kiện cho kết quả đối chiếu mới nhất.');
 if(!vnd(InvoiceTotal))reasons.push('Chưa có tổng hóa đơn hợp lệ theo đơn vị VND.');
 const configured=[PerVisitLimit,AnnualLimit,AnnualUsed,PaidOnClaimThisYear,PaidSoFar].every(vnd)&&CoPayPercent!=null;
 if(!configured)reasons.push('Chưa có cấu hình quyền lợi hoặc hạn mức hợp lệ cho hợp đồng.');
 const annualRemaining=configured?Math.max(0,AnnualLimit-AnnualUsed):null;
 // Add back this claim's usage to calculate its full benefit, then deduct payments once.
 const availableForClaim=configured?Math.max(0,AnnualLimit-AnnualUsed+PaidOnClaimThisYear)+PaidSoFar-PaidOnClaimThisYear:0;
 const input={lines:lines.map(line=>({...line,LineAmount:vnd(line.LineAmount)?line.LineAmount:null})),
  invoiceTotal:InvoiceTotal,coPayPercent:CoPayPercent,perVisitLimit:PerVisitLimit,annualRemaining:availableForClaim,paidSoFar:PaidSoFar};
 let result=null;
 if(vnd(InvoiceTotal)&&configured){
  try{result=computeBenefit(input);}catch(error){if(!(error instanceof RangeError))throw error;reasons.push(error.message);}
 }
 if(result)reasons.push(...result.reasons);
 if(config.SuccessCount===1&&result?.disputedCost>0)
  reasons.push('Cần xử lý hết các dòng nghi vấn trước khi hoàn tất chi trả đợt 2.');
 // Never close quietly when the recalculated benefit is below what was already paid (overpayment).
 if(result&&!result.blocked&&result.benefit<PaidSoFar)
  reasons.push('Quyền lợi tính lại '+fmtVnd(result.benefit)+' ₫ thấp hơn số đã chi trả '+fmtVnd(PaidSoFar)+
   ' ₫. Không thể khép hồ sơ: cần kiểm tra các dòng và xử lý phần đã chi vượt.');
 const blocked=reasons.length>0;
 const potential=!blocked&&result.disputedCost>0?computeBenefit({...input,lines:input.lines.map(line=>
  line.ConfirmedBy==null||line.Category==='UNCERTAIN'?{...line,ConfirmedBy:1,Category:'COVERED'}:line)}).benefit:result?.benefit;
 return {invoiceTotal:InvoiceTotal,coPayPercent:CoPayPercent,perVisitLimit:PerVisitLimit,annualLimit:AnnualLimit,annualRemaining,flags:[],
  coveredCost:0,excludedCost:0,disputedCost:InvoiceTotal??0,benefit:0,patientShareSoFar:0,calculationBase:null,
  paidSoFar:PaidSoFar,trancheOnePaid:config.TrancheOnePaid,...result,blocked,reasons,
  trancheAmount:blocked?0:Math.min(result.trancheAmount,annualRemaining),potentialBenefit:potential??null};
}

const publicLine=line=>({lineNo:line.LineNo,description:line.Description,quantity:line.Quantity,unitPrice:line.UnitPrice,lineAmount:line.LineAmount,
 suggestedCategory:line.SuggestedCategory,category:line.Category,reason:line.Reason,confirmedBy:line.ConfirmedBy,confirmedAt:line.ConfirmedAt,
 locked:Boolean(line.Locked)});
const same=(a,b)=>typeof a==='string'||typeof b==='string'?String(a??'').trim()===String(b??'').trim():(a??null)===(b??null);
// A client may send a paid line back unchanged (whole table); that is a no-op, any real change is refused.
const unchangedLine=(saved,change)=>!change.remove&&change.confirm&&same(saved.Description,change.description)&&
 same(saved.Quantity,change.quantity)&&same(saved.UnitPrice,change.unitPrice)&&same(saved.LineAmount,change.lineAmount)&&
 same(saved.Category,change.category)&&same(saved.Reason,change.reason);

async function journal(run,params,event,result,details={}){
 await run(`INSERT ins.ClaimEvent(ClaimId,ActorUserId,EventType,FromStatus,ToStatus,DetailsJson)
  SELECT @cid,@actor,@event,@before,WorkflowStatus,@details FROM ins.Claim WHERE ClaimId=@cid;`,
 {cid:params.cid,actor:params.actor,event,before:params.before,
  details:JSON.stringify({requestId:params.request,payloadHash:params.hash,result,...details})});
}

async function getLines(user,number){
 return withClaim(user,number,'lines',null,async(run,params,claim)=>{
  const draft=await loadLines(run,params,['PAID','REJECTED'].includes(claim.WorkflowStatus));
  const {lines}=draft;
  const config=await loadCalculation(run,params);
  if(!config)conflict('Hồ sơ chưa có dữ liệu gửi hợp lệ.');
  const benefit=summarize(draft,config);
  const trancheNo=claim.WorkflowStatus==='PAID'?null:config.SuccessCount===0?1:config.SuccessCount===1?2:null;
  return {version:claim.CurrentDataVersion,rowVersion:claim.RowVer,workflowStatus:claim.WorkflowStatus,
   evaluationId:config.EvaluationId,trancheNo,canPay:claim.WorkflowStatus==='PAYMENT_SETTLEMENT'&&!benefit.blocked&&!draft.changed&&
    (trancheNo===1?benefit.trancheAmount>0||benefit.disputedCost===0:trancheNo===2),
   invoiceTotal:benefit.invoiceTotal,coPayPercent:benefit.coPayPercent,perVisitLimit:benefit.perVisitLimit,annualRemaining:benefit.annualRemaining,
   paidSoFar:benefit.paidSoFar,lines:lines.map(publicLine),reviewNotes:draft.reviewNotes??[],benefit};
 });
}

async function confirmLines(user,number,body){
 if(!staff(user))fail('Chỉ nhân viên được xác nhận dòng chi phí.',403);
 const keys=validateWrite(body),changes=validateLines(body);
 return withClaim(user,number,'lines',{keys,payload:{changes}},async(run,params,claim)=>{
  const draft=await loadLines(run,params,false);
  const {lines,keywords,issue}=draft;
  if(issue)conflict(issue);
  const byNumber=new Map(lines.map(line=>[line.LineNo,line]));
  let nextLineNo=lines.at(-1)?.LineNo??0;
  const edits=changes.map(change=>{
   const current=byNumber.get(change.lineNo);
   if(change.lineNo!==null&&!current)conflict('Dòng chi phí đã thay đổi. Hãy tải lại dữ liệu.');
   if(current?.Locked){
    if(!unchangedLine(current,change))conflict('Dòng '+change.lineNo+' đã khóa theo quyết định đợt 1 nên không thể sửa hoặc xóa.');
    return null;
   }
   if(change.remove)return change;
   const {suggestedCategory}=classifyLine(change.description,keywords);
   return {...change,lineNo:change.lineNo??++nextLineNo,isNew:!current,suggestedCategory};
  }).filter(Boolean);
  if(lines.length+edits.filter(line=>line.isNew).length-edits.filter(line=>line.remove).length<1)
   fail('Hồ sơ cần có ít nhất một dòng chi phí.');
  if(edits.length){
   await persistDraft(run,params,draft);
   await run(`DECLARE @changes TABLE([lineNo] int PRIMARY KEY,description nvarchar(1000),quantity decimal(18,4),unitPrice decimal(19,2),
   lineAmount decimal(19,2),suggestedCategory varchar(10),category varchar(10),reason nvarchar(1000),confirm bit,isNew bit,[remove] bit);
   INSERT @changes SELECT * FROM OPENJSON(@edits) WITH([lineNo] int,description nvarchar(1000),quantity decimal(18,4),unitPrice decimal(19,2),
    lineAmount decimal(19,2),suggestedCategory varchar(10),category varchar(10),reason nvarchar(1000),confirm bit,isNew bit,[remove] bit);
   DELETE a FROM ins.ClaimLineAssessment a JOIN @changes x ON x.[lineNo]=a.[LineNo]
    WHERE a.ClaimId=@cid AND a.DataVersion=@version AND x.[remove]=1;
   UPDATE a SET Description=x.description,Quantity=x.quantity,UnitPrice=x.unitPrice,LineAmount=x.lineAmount,SuggestedCategory=x.suggestedCategory,
    Category=x.category,Reason=x.reason,ConfirmedBy=CASE WHEN x.confirm=1 THEN @actor END,ConfirmedAt=CASE WHEN x.confirm=1 THEN SYSUTCDATETIME() END
    FROM ins.ClaimLineAssessment a JOIN @changes x ON x.[lineNo]=a.[LineNo]
    WHERE a.ClaimId=@cid AND a.DataVersion=@version AND x.isNew=0;
   INSERT ins.ClaimLineAssessment(ClaimId,DataVersion,[LineNo],Description,Quantity,UnitPrice,LineAmount,SuggestedCategory,Category,Reason,ConfirmedBy,ConfirmedAt)
    SELECT @cid,@version,[lineNo],description,quantity,unitPrice,lineAmount,suggestedCategory,category,reason,
     CASE WHEN confirm=1 THEN @actor END,CASE WHEN confirm=1 THEN SYSUTCDATETIME() END FROM @changes WHERE isNew=1;
   UPDATE ins.Claim SET UpdatedAt=SYSUTCDATETIME() WHERE ClaimId=@cid;`,{...params,edits:JSON.stringify(edits)});
  }
  const [[state]]=edits.length?await run('SELECT RowVer FROM ins.Claim WHERE ClaimId=@cid;',params):[[claim]];
  const result={ok:true,version:params.version,rowVersion:state.RowVer,replayed:false};
  await journal(run,{...params,before:claim.WorkflowStatus},'LINES_CONFIRMED',result,{lineNos:edits.map(line=>line.lineNo)});
  return result;
 });
}

async function requestDisputed(run,params,config,lines,message){
 const disputed=lines.filter(line=>line.ConfirmedBy==null||line.Category==='UNCERTAIN');
 const items=disputed.map(line=>({type:line.SourceDocumentType||'COST_STATEMENT',
  instruction:'Dòng '+line.LineNo+' · '+(line.Description||'Chưa đọc được mô tả').replace(/\s+/g,' ').slice(0,380)+' · '+fmtVnd(line.LineAmount)+' ₫'}));
 const shortMessage=['Vui lòng gửi chứng từ làm rõ các dòng chi phí trong danh sách yêu cầu bổ sung.',message].filter(Boolean).join('\n');
 const [[request]]=await run(`DECLARE @decision bigint,@rid bigint;
  INSERT ins.StaffDecision(ClaimId,EvaluationRunId,ActionCode,Reason,CustomerMessage,DecidedBy)
  VALUES(@cid,@evaluation,'REQUEST_INFO',N'Làm rõ các dòng chi phí nghi vấn sau chi trả đợt 1.',@customerMessage,@actor);
  SET @decision=SCOPE_IDENTITY();
  UPDATE ins.SupplementRequest SET StatusCode='CANCELLED' WHERE ClaimId=@cid AND StatusCode='OPEN';
  INSERT ins.SupplementRequest(ClaimId,StaffDecisionId) VALUES(@cid,@decision);
  SET @rid=SCOPE_IDENTITY();
  INSERT ins.SupplementItem(SupplementRequestId,DocumentTypeCode,IssueCode,Instruction)
  SELECT @rid,type,'DISPUTED_LINE',instruction FROM OPENJSON(@items) WITH(type varchar(30),instruction nvarchar(1000));
  INSERT ins.NotificationOutbox(ClaimId,RecipientUserId,EventKey,ChannelCode,Title,Body,DeliveryStatus,SentAt)
  SELECT @cid,CustomerUserId,CONCAT('TRANCHE_SUPPLEMENT:',@request),'PORTAL',N'Yêu cầu bổ sung chứng từ',
   @customerMessage,'SENT',SYSUTCDATETIME() FROM ins.Claim WHERE ClaimId=@cid;
  INSERT ins.ClaimEvent(ClaimId,ActorUserId,EventType,FromStatus,ToStatus,ReferenceType,ReferenceId,DetailsJson)
  VALUES(@cid,@actor,'SUPPLEMENT_REQUESTED','PAYMENT_SETTLEMENT','PENDING_INFO','SupplementRequest',@rid,@details);
  SELECT @rid SupplementRequestId;`,{...params,evaluation:config.EvaluationId,items:JSON.stringify(items),
   customerMessage:shortMessage,details:JSON.stringify({note:shortMessage})});
 return request.SupplementRequestId;
}

async function payTranche(user,number,body){
 if(!staff(user))fail('Chỉ nhân viên được chi trả.',403);
 const keys=validateWrite(body),{trancheNo,requestInfoForDisputed}=body;
 if(![1,2].includes(trancheNo)||typeof requestInfoForDisputed!=='boolean'||(trancheNo===2&&requestInfoForDisputed))
  fail('Đợt chi trả hoặc lựa chọn yêu cầu bổ sung không hợp lệ.');
 const note=text(body.note??'',1500),supplementMessage=text(body.supplementMessage??'',900);
 const payload={trancheNo,requestInfoForDisputed,note,supplementMessage};
 return withClaim(user,number,'tranche',{keys,payload},async(run,params,claim)=>{
  const draft=await loadLines(run,params,claim.WorkflowStatus==='PAID');
  const {lines}=draft;
  const config=await loadCalculation(run,params);
  if(!config)conflict('Hồ sơ chưa có dữ liệu gửi hợp lệ.');
  if(draft.changed)conflict('Bảng dòng đã thay đổi. Hãy tải lại dữ liệu.');
  if(config.SuccessCount!==trancheNo-1||(trancheNo===2&&config.TrancheOnePaid<=0))
   conflict('Đợt chi trả đã hoàn tất hoặc chưa đến lượt.');
  const summary=summarize(draft,config);
  if(summary.blocked)conflict(summary.reasons.join(' '));
  const amount=summary.trancheAmount;
  if(trancheNo===1&&amount<=0&&summary.disputedCost>0)
   conflict('Quyền lợi chắc chắn của đợt 1 phải lớn hơn 0 đồng khi còn dòng nghi vấn.');
  const pendingAmount=trancheNo===1?Math.min(Math.max(0,(summary.potentialBenefit??summary.benefit)-amount),Math.max(0,summary.annualRemaining-amount)):0;
  const closeClaim=trancheNo===2||summary.disputedCost===0||pendingAmount===0;
  const saveNote=[amount===0?(trancheNo===1?'Khép hồ sơ 0 đồng vì không có chi phí thuộc quyền lợi chi trả.':'Khép hồ sơ vì quyền lợi bổ sung còn lại là 0 đồng.'):'Quyền lợi tính theo dòng · đợt '+trancheNo+'.',
   summary.flags.includes('ROUNDING')?'ROUNDING · Cơ sở tính '+fmtVnd(summary.calculationBase)+' ₫.':'',note].filter(Boolean).join(' ');
  const [[settlement]]=await run(`EXEC ins.usp_SaveSettlement @ClaimId=@cid,@ActorUserId=@actor,@ApprovedAmount=@amount,
   @CalculationNote=@note,@TrancheNo=@trancheNo;`,{...params,amount,note:saveNote,trancheNo});
  let attempt=null,supplementRequestId=null;
  if(trancheNo===1&&!closeClaim&&summary.disputedCost>0&&requestInfoForDisputed)
   supplementRequestId=await requestDisputed(run,params,config,lines,supplementMessage);
  if(amount>0){
   [[attempt]]=await run(`EXEC ins.usp_ExecuteMockPayment @ClaimId=@cid,@ActorUserId=@actor,@IdempotencyKey=@request,
    @SimulateSuccess=1,@TrancheNo=@trancheNo,@CloseClaim=@closeClaim;`,{...params,trancheNo,closeClaim:closeClaim?1:0});
   if(attempt?.StatusCode!=='SUCCEEDED')throw Error('Mock payment did not succeed');
  }
  const [[state]]=await run('SELECT WorkflowStatus,RowVer FROM ins.Claim WHERE ClaimId=@cid;',params);
  const result={ok:true,trancheNo,amount,mode:'MOCK',workflowStatus:state.WorkflowStatus,rowVersion:state.RowVer,settlementId:settlement?.SettlementId??null,
   paymentAttemptId:attempt?.PaymentAttemptId??null,supplementRequestId,replayed:false};
  await journal(run,{...params,before:claim.WorkflowStatus},'TRANCHE_CONFIRMED',result,{trancheNo,pendingAmount,note:saveNote,
   ...(trancheNo===1&&{billBasis:{version:params.version,evaluationId:config.EvaluationId,sourceKey:draft.sourceKey,lines:lines.map(snapshotLine)}})});
  return result;
 });
}

module.exports={getLines,confirmLines,payTranche};
