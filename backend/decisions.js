'use strict';
const crypto=require('node:crypto');
const {query}=require('./db'),{fail,uuid}=require('./claims');
const {otherInvoices,matchingInvoice,billEvidenceVersion}=require('./rules');
const actions=['APPROVE_CONDITIONS','REJECT_MANUAL','CONFIRM_REJECTION'];
async function decide(user,number,body){
 if(!['STAFF','ASSESSOR','ADMIN'].includes(user.role))fail('Chỉ nhân viên thẩm định được lưu quyết định.',403);
 if(!body||!actions.includes(body.action)||!uuid(body.requestId)||!Number.isSafeInteger(body.version)||body.version<1||!Number.isSafeInteger(body.evaluationId)||body.evaluationId<1)fail('Quyết định hoặc phiên bản hồ sơ không hợp lệ.');
 if('amount' in body||'approvedAmount' in body)fail('Bước duyệt điều kiện không nhập số tiền chi trả.');
 const reason=typeof body.reason==='string'?body.reason.trim():'',message=typeof body.customerMessage==='string'?body.customerMessage.trim():'';
 if(!reason||reason.length>1500||!message||message.length>1500)fail('Nhập lý do và thông báo cho khách hàng, tối đa 1.500 ký tự mỗi mục.');
 const row=typeof body.rowVersion==='string'?Buffer.from(body.rowVersion,'base64'):Buffer.alloc(0);
 if(row.length!==8||row.toString('base64')!==body.rowVersion)fail('Thiếu phiên bản trạng thái hồ sơ. Hãy tải lại dữ liệu.');
 const payload={action:body.action,version:body.version,evaluationId:body.evaluationId,rowVersion:body.rowVersion,reason,customerMessage:message,acknowledgeWarnings:body.acknowledgeWarnings===true};
 const hash=crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
 try{
  const [rows]=await query(`SET XACT_ABORT ON;BEGIN TRANSACTION;
  DECLARE @lock int,@cid bigint,@customer bigint,@status varchar(30),@eid bigint,@sid bigint,@decision bigint,@target varchar(30),@oldClaim bigint,@oldActor bigint,@oldHash varchar(64);
  EXEC @lock=sys.sp_getapplock @Resource=@request,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;
  IF @lock<0 THROW 52600,'Decision busy',1;
  SELECT @oldClaim=ClaimId,@oldActor=ActorUserId,@oldHash=JSON_VALUE(DetailsJson,'$.payloadHash'),@decision=ReferenceId,@target=ToStatus FROM ins.ClaimEvent
  WHERE EventType IN('STAFF_APPROVED_CONDITIONS','STAFF_REJECTED') AND JSON_VALUE(DetailsJson,'$.requestId')=@request;
  IF @decision IS NOT NULL BEGIN
   IF ISNULL(@oldActor,-1)<>@actor OR ISNULL(@oldHash,'')<>@hash OR NOT EXISTS(SELECT 1 FROM ins.Claim WHERE ClaimId=@oldClaim AND ClaimNumber=@number) THROW 52601,'Request reused',1;
   SELECT @decision StaffDecisionId,@target WorkflowStatus,CONVERT(bit,1) Replayed;COMMIT;RETURN;
  END;
  EXEC @lock=sys.sp_getapplock @Resource='CLAIMDESK_RULES',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;
  IF @lock<0 THROW 52600,'Decision busy',1;
  IF NOT EXISTS(SELECT 1 FROM ins.AppUser WHERE UserId=@actor AND IsEnabled=1 AND RoleCode IN('STAFF','ASSESSOR','ADMIN')) THROW 52602,'Reviewer forbidden',1;
  SELECT @cid=ClaimId,@customer=CustomerUserId,@status=WorkflowStatus FROM ins.Claim WITH(UPDLOCK,HOLDLOCK)
  WHERE ClaimNumber=@number AND CurrentDataVersion=@version AND RowVer=CONVERT(binary(8),@rowhex,2);
  IF @cid IS NULL THROW 52603,'Claim changed',1;
  IF @action<>'APPROVE_CONDITIONS' AND EXISTS(SELECT 1 FROM ins.PaymentAttempt WHERE ClaimId=@cid AND StatusCode IN('SUCCEEDED','CREATED','PROCESSING','UNKNOWN'))
   THROW 52608,'Claim already paid in part',1;
  IF NOT((@status='AUTO_REJECTED' AND @action='CONFIRM_REJECTION') OR (@status='MANUAL_REVIEW' AND @action IN('APPROVE_CONDITIONS','REJECT_MANUAL')) OR (@status='PAYMENT_SETTLEMENT' AND @action='REJECT_MANUAL'))
   THROW 52604,'Decision not allowed',1;
  SELECT TOP(1) @eid=EvaluationRunId,@sid=SubmissionId FROM ins.EvaluationRun WHERE ClaimId=@cid AND DataVersion=@version ORDER BY EvaluationRunId DESC;
  IF @eid IS NULL OR @eid<>@evaluation OR NOT EXISTS(SELECT 1 FROM ins.EvaluationRun WHERE EvaluationRunId=@eid AND StatusCode='COMPLETED' AND JSON_VALUE(InputSnapshotJson,'$.automatedRulesExecuted')='true')
   THROW 52605,'Evaluation stale',1;
  IF EXISTS(SELECT 1 FROM ins.OcrJob WHERE SubmissionId=@sid AND StatusCode IN('QUEUED','RUNNING')) THROW 52605,'Evaluation stale',1;
  IF EXISTS(SELECT 1 FROM ins.SubmissionDocument sd
   OUTER APPLY(SELECT TOP(1) ExtractionRunId FROM ins.ExtractionRun WHERE DocumentFileId=sd.DocumentFileId ORDER BY ExtractionRunId DESC)x
   LEFT JOIN ins.EvaluationDocument ed ON ed.EvaluationRunId=@eid AND ed.DocumentFileId=sd.DocumentFileId
   WHERE sd.SubmissionId=@sid AND (ed.DocumentFileId IS NULL OR ISNULL(ed.ExtractionRunId,0)<>ISNULL(x.ExtractionRunId,0))) THROW 52605,'Evaluation stale',1;
  IF EXISTS(SELECT 1 FROM ins.FieldCorrection fc JOIN ins.ExtractedField ef ON ef.ExtractedFieldId=fc.ExtractedFieldId JOIN ins.EvaluationDocument ed ON ed.ExtractionRunId=ef.ExtractionRunId
   JOIN ins.EvaluationRun e ON e.EvaluationRunId=ed.EvaluationRunId WHERE e.EvaluationRunId=@eid AND fc.ChangedAt>e.StartedAt) THROW 52605,'Evaluation stale',1;
  IF EXISTS(SELECT 1 FROM ins.RuleDefinition d JOIN ins.EvaluationRun e ON e.RuleSetId=d.RuleSetId WHERE e.EvaluationRunId=@eid
   AND NOT EXISTS(SELECT 1 FROM ins.EvaluationResult r WHERE r.EvaluationRunId=@eid AND r.RuleCode=d.RuleCode)) THROW 52605,'Evaluation stale',1;
  IF @action='APPROVE_CONDITIONS' BEGIN
   IF NOT EXISTS(SELECT 1 FROM ins.EvaluationRun e JOIN ins.RuleSet s ON s.RuleSetId=e.RuleSetId WHERE e.EvaluationRunId=@eid AND s.VersionCode='DEMO_RULES_V6_DOCUMENTS'
    AND JSON_VALUE(e.InputSnapshotJson,'$.billEvidenceVersion')=@billVersion) THROW 52605,'Evaluation stale',1;
   IF EXISTS(SELECT 1 FROM ins.EvaluationResult r JOIN ins.RuleDefinition d ON d.RuleSetId=r.RuleSetId AND d.RuleCode=r.RuleCode
    WHERE r.EvaluationRunId=@eid AND r.Outcome IN('FAIL','ERROR') AND d.FailureRoute IN('AUTO_REJECTED','PENDING_INFO')) THROW 52606,'Blocking rules',1;
   IF EXISTS(SELECT 1 FROM ins.EvaluationResult WHERE EvaluationRunId=@eid AND Outcome IN('FAIL','UNKNOWN','ERROR')) AND @ack<>1 THROW 52607,'Warnings unacknowledged',1;
   SELECT * INTO #other FROM (`+otherInvoices+`)o;
   SELECT DISTINCT o.ClaimNumber,o.WorkflowStatus INTO #matches FROM ins.InvoiceSnapshot i JOIN #other o ON ${matchingInvoice}
    WHERE i.EvaluationRunId=@eid;
   IF EXISTS(SELECT 1 FROM #matches WHERE WorkflowStatus='PAID') THROW 52606,'Blocking rules',1;
   IF EXISTS(SELECT 1 FROM #matches m WHERE NOT EXISTS(SELECT 1 FROM ins.EvaluationResult r
    CROSS APPLY OPENJSON(r.EvidenceJson) WITH(ClaimNumber varchar(50))j WHERE r.EvaluationRunId=@eid AND r.RuleCode='R4_1_OPEN' AND j.ClaimNumber=m.ClaimNumber))
    THROW 52605,'Evaluation stale',1;
  END;
  SET @target=CASE WHEN @action='APPROVE_CONDITIONS' THEN 'PAYMENT_SETTLEMENT' ELSE 'REJECTED' END;
  IF @action<>'APPROVE_CONDITIONS' UPDATE ins.Settlement SET IsCurrent=0 WHERE ClaimId=@cid AND IsCurrent=1;
  INSERT ins.StaffDecision(ClaimId,EvaluationRunId,ActionCode,Reason,CustomerMessage,DecidedBy)
  VALUES(@cid,@eid,@action,@reason,@message,@actor);SET @decision=SCOPE_IDENTITY();
  UPDATE ins.Claim SET WorkflowStatus=@target,SettlementStage=CASE WHEN @action='APPROVE_CONDITIONS' THEN 'WAITING_AMOUNT_ENTRY' ELSE NULL END,UpdatedAt=SYSUTCDATETIME() WHERE ClaimId=@cid;
  INSERT ins.ClaimEvent(ClaimId,ActorUserId,EventType,FromStatus,ToStatus,ReferenceType,ReferenceId,DetailsJson)
  VALUES(@cid,@actor,CASE WHEN @action='APPROVE_CONDITIONS' THEN 'STAFF_APPROVED_CONDITIONS' ELSE 'STAFF_REJECTED' END,@status,@target,'StaffDecision',@decision,@details);
  INSERT ins.NotificationOutbox(ClaimId,RecipientUserId,EventKey,ChannelCode,Title,Body,DeliveryStatus,SentAt)
  VALUES(@cid,@customer,'STAFF_DECISION:'+@request,'PORTAL',CASE WHEN @action='APPROVE_CONDITIONS' THEN N'Hồ sơ đã được duyệt điều kiện' ELSE N'Kết quả xét duyệt: từ chối hồ sơ' END,@message,'SENT',SYSUTCDATETIME());
  SELECT @decision StaffDecisionId,@target WorkflowStatus,CONVERT(bit,0) Replayed;COMMIT;`,
  {number,billVersion:billEvidenceVersion,request:body.requestId,hash,rowhex:row.toString('hex'),version:body.version,evaluation:body.evaluationId,actor:user.id,action:body.action,reason,message,ack:payload.acknowledgeWarnings?1:0,
   details:JSON.stringify({requestId:body.requestId,payloadHash:hash,note:reason,action:body.action,evaluationId:body.evaluationId,acknowledgeWarnings:payload.acknowledgeWarnings})});
  return {ok:true,...rows[0]};
 }catch(e){
  if(/Request reused/.test(e.message))fail('Mã thao tác đã được dùng với nội dung khác. Hãy tải lại hồ sơ.',409);
  if(/Reviewer forbidden/.test(e.message))fail('Tài khoản không có quyền lưu quyết định.',403);
  if(/Blocking rules/.test(e.message))fail('Hồ sơ còn lỗi điều kiện bảo hiểm, thiếu chứng từ hoặc hóa đơn đã chi trả. Chưa thể phê duyệt điều kiện.',409);
  if(/Claim already paid in part/.test(e.message))fail('Hồ sơ đã có khoản chi trả thành công nên không thể từ chối. Hãy thẩm định phần còn lại.',409);
  if(/Warnings unacknowledged/.test(e.message))fail('Cần xác nhận đã kiểm tra các cảnh báo trước khi phê duyệt.',409);
  if(/Evaluation stale/.test(e.message))fail('Kết quả đối chiếu chưa có hoặc đã thay đổi. Hãy chạy lại Đối chiếu quy tắc rồi kiểm tra hồ sơ.',409);
  if(/Claim changed|Decision not allowed|Decision busy/.test(e.message))fail('Hồ sơ vừa thay đổi, đã có quyết định hoặc không ở đúng hàng đợi. Hãy tải lại dữ liệu.',409);
  throw e;
 }
}
module.exports={decide};
