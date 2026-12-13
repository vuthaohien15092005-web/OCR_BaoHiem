'use strict';
const {query}=require('./db');
const {staff,fail,uuid,requiredDocs}=require('./claims');
const {activeFile}=require('./active-files');
function authorize(user){if(!staff(user))fail('Chỉ nhân viên được truy cập chức năng này.',403);}
async function detail(user,number){
 authorize(user);
 const sets=await query(`DECLARE @cid bigint=(SELECT ClaimId FROM ins.Claim WHERE ClaimNumber=@number),@sid bigint,@eid bigint;
 IF @cid IS NULL THROW 52100,'Claim not found',1;
 SELECT TOP(1) @sid=SubmissionId FROM ins.ClaimSubmission WHERE ClaimId=@cid ORDER BY SubmissionNo DESC;
 SELECT TOP(1) @eid=EvaluationRunId FROM ins.EvaluationRun WHERE ClaimId=@cid AND DataVersion=(SELECT CurrentDataVersion FROM ins.Claim WHERE ClaimId=@cid) ORDER BY EvaluationRunId DESC;
 SELECT p.PolicyNumber,p.EffectiveDate,p.ExpiryDate,pe.FullName OwnerName,m.MemberNumber,m.CoverageStart,m.CoverageEnd,
 ip.FullName InsuredName,ip.IdentityNumber,ip.DateOfBirth,
 (SELECT TOP(1) StatusCode FROM ins.PolicyStatusPeriod ps WHERE ps.PolicyId=p.PolicyId AND ps.ValidFrom<=COALESCE(s.VisitDate,s.AdmissionDate)
 AND (ps.ValidTo IS NULL OR ps.ValidTo>=COALESCE(s.VisitDate,s.AdmissionDate)) ORDER BY ps.ValidFrom DESC) StatusAtEvent
 FROM ins.Claim c JOIN ins.Policy p ON p.PolicyId=c.PolicyId JOIN ins.Person pe ON pe.PersonId=p.PolicyholderPersonId
 JOIN ins.PolicyMember m ON m.PolicyMemberId=c.PolicyMemberId JOIN ins.Person ip ON ip.PersonId=m.PersonId
 JOIN ins.ClaimSubmission s ON s.SubmissionId=@sid WHERE c.ClaimId=@cid;
 SELECT e.*,r.VersionCode FROM ins.EvaluationRun e JOIN ins.RuleSet r ON r.RuleSetId=e.RuleSetId WHERE EvaluationRunId=@eid;
 SELECT r.RuleCode,d.RuleName,d.FailureRoute,r.Outcome,r.Details FROM ins.EvaluationResult r JOIN ins.RuleDefinition d ON d.RuleCode=r.RuleCode AND d.RuleSetId=r.RuleSetId WHERE r.EvaluationRunId=@eid;
 SELECT FieldCode,LeftSource,LeftValue,RightSource,RightValue,ResultCode,Explanation FROM ins.ComparisonResult WHERE EvaluationRunId=@eid;
 SELECT e.EventType,e.FromStatus,e.ToStatus,e.DetailsJson,e.OccurredAt,p.FullName ActorName FROM ins.ClaimEvent e
 LEFT JOIN ins.AppUser u ON u.UserId=e.ActorUserId LEFT JOIN ins.Person p ON p.PersonId=u.PersonId WHERE ClaimId=@cid ORDER BY ClaimEventId DESC;
 SELECT SubmissionId,SubmissionNo,DataVersion,SubmittedAt,HospitalName,DiagnosisText FROM ins.ClaimSubmission WHERE ClaimId=@cid ORDER BY SubmissionNo DESC;
 SELECT f.DocumentFileId,f.DocumentTypeCode,f.OriginalFileName,ef.FieldCode,ef.RawValue,ef.NormalizedValue,ef.ConfidenceScore,ef.ValueStatus,ef.PageNumber FROM ins.SubmissionDocument sd
 JOIN ins.DocumentFile f ON f.DocumentFileId=sd.DocumentFileId
 CROSS APPLY(SELECT TOP(1) ExtractionRunId,StatusCode FROM ins.ExtractionRun e WHERE e.DocumentFileId=f.DocumentFileId ORDER BY ExtractionRunId DESC)e
 JOIN ins.ExtractedField ef ON ef.ExtractionRunId=e.ExtractionRunId WHERE sd.SubmissionId=@sid AND e.StatusCode='SUCCEEDED' AND ${activeFile('f','@sid')};
 SELECT i.DocumentTypeCode,i.IssueCode,i.Instruction,r.StatusCode,r.RequestedAt FROM ins.SupplementRequest r JOIN ins.SupplementItem i ON i.SupplementRequestId=r.SupplementRequestId WHERE r.ClaimId=@cid ORDER BY r.SupplementRequestId DESC;
 SELECT h.DiseaseCode,h.DeclarationText,h.DeclaredOn FROM ins.HealthDeclaration h JOIN ins.Claim c ON c.PolicyMemberId=h.PolicyMemberId WHERE c.ClaimId=@cid;
 SELECT TOP(1) ApprovedAmount,CurrencyCode,CalculationNote,EnteredAt FROM ins.Settlement WHERE ClaimId=@cid AND IsCurrent=1;
 SELECT j.JobId,j.StatusCode,j.FileCount,j.ProcessedFiles,j.AttemptCount,j.ErrorMessage,j.StartedAt,j.CompletedAt FROM ins.OcrJob j WHERE j.SubmissionId=@sid;
 SELECT f.DocumentFileId,f.DocumentTypeCode,f.OriginalFileName,e.ExtractionRunId,e.EngineType,e.StatusCode,e.ConfidenceScore,e.ErrorMessage,e.CompletedAt,
 LEFT(e.RawText,30000) RawText,DATALENGTH(e.RawText)/2 TextLength,JSON_QUERY(e.RawResultJson,'$.warnings') Warnings,JSON_QUERY(e.RawResultJson,'$.ai') Ai,JSON_QUERY(e.RawResultJson,'$.qr') Qr,JSON_VALUE(e.RawResultJson,'$.pageCount') PageCount
 FROM ins.SubmissionDocument sd JOIN ins.DocumentFile f ON f.DocumentFileId=sd.DocumentFileId
 CROSS APPLY(SELECT TOP(1) * FROM ins.ExtractionRun e WHERE e.DocumentFileId=f.DocumentFileId ORDER BY ExtractionRunId DESC)e
 WHERE sd.SubmissionId=@sid AND ${activeFile('f','@sid')} ORDER BY f.DocumentFileId;
 SELECT CurrentDataVersion,WorkflowStatus,RowVer FROM ins.Claim WHERE ClaimId=@cid;
 `,{number}).catch(e=>{if(/Claim not found/.test(e.message))fail('Không tìm thấy hồ sơ.',404);throw e;});
 return {policy:sets[0][0]||null,evaluation:sets[1][0]||null,checks:sets[2],comparisons:sets[3],events:sets[4],submissions:sets[5],extractions:sets[6],supplementItems:sets[7],healthDeclarations:sets[8],settlement:sets[9][0]||null,ocrJob:sets[10][0]||null,extractionRuns:sets[11],claimState:sets[12][0]};
}
async function supplement(user,number,body){
 authorize(user);
 const note=typeof body.note==='string'?body.note.trim():'',items=body.items;
 if(!note||note.length>900||!uuid(body.requestId)||!Number.isSafeInteger(body.version)||body.version<1)fail('Ghi chú hoặc phiên bản hồ sơ không hợp lệ.');
 if(!Array.isArray(items)||!items.length||items.length>4||new Set(items.map(i=>i.category)).size!==items.length)fail('Chọn ít nhất một loại chứng từ cần bổ sung.');
 const allowed=['INVOICE','COST_STATEMENT','PRESCRIPTION','DISCHARGE_SUMMARY'];
 const reasons={BLURRY:'Ảnh mờ, khó đọc',CROPPED:'Thiếu góc hoặc thiếu trang',MISSING:'Thiếu chứng từ',OTHER:'Cần làm rõ thông tin'};
 for(const i of items)if(!allowed.includes(i.category)||!reasons[i.issue])fail('Loại chứng từ hoặc lý do không hợp lệ.');
 const checklist=items.map(i=>({DocumentTypeCode:i.category,IssueCode:i.issue,Instruction:reasons[i.issue]+'. '+note}));
 const message=items.map(i=>({INVOICE:'Hóa đơn tài chính',COST_STATEMENT:'Bảng kê chi phí',PRESCRIPTION:'Đơn thuốc',DISCHARGE_SUMMARY:'Giấy ra viện'})[i.category]+': '+reasons[i.issue]).join('\n')+'\n'+note;
 try{
  await query(`SET XACT_ABORT ON; BEGIN TRANSACTION;
  DECLARE @lock int,@cid bigint,@customer bigint,@sid bigint,@rule int,@eid bigint,@did bigint,@rid bigint,@treatment varchar(15),@status varchar(30);
  EXEC @lock=sys.sp_getapplock @Resource=@request,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;
  IF @lock<0 THROW 52101,'Busy',1;
  IF EXISTS(SELECT 1 FROM ins.NotificationOutbox n JOIN ins.Claim c ON c.ClaimId=n.ClaimId WHERE n.EventKey=@eventkey AND c.ClaimNumber=@number)
  BEGIN COMMIT; RETURN; END;
  SELECT @cid=ClaimId,@customer=CustomerUserId,@status=WorkflowStatus FROM ins.Claim WITH(UPDLOCK,HOLDLOCK)
  WHERE ClaimNumber=@number AND CurrentDataVersion=@version AND WorkflowStatus IN('SUBMITTED','PROCESSING','MANUAL_REVIEW','AUTO_REJECTED','PENDING_INFO');
  IF @cid IS NULL THROW 52102,'Claim changed',1;
  SELECT TOP(1) @sid=SubmissionId,@treatment=TreatmentType FROM ins.ClaimSubmission WHERE ClaimId=@cid ORDER BY SubmissionNo DESC;
  IF EXISTS(SELECT 1 FROM OPENJSON(@items) WITH(DocumentTypeCode varchar(30)) WHERE DocumentTypeCode NOT IN('INVOICE','COST_STATEMENT',CASE WHEN @treatment='INPATIENT' THEN 'DISCHARGE_SUMMARY' ELSE 'PRESCRIPTION' END))
  THROW 52103,'Invalid document category',1;
  SELECT TOP(1) @rule=RuleSetId FROM ins.RuleSet WHERE IsPublished=1 ORDER BY RuleSetId DESC;
  IF @rule IS NULL THROW 52104,'No published ruleset',1;
  INSERT ins.EvaluationRun(ClaimId,SubmissionId,DataVersion,RuleSetId,StatusCode,AutoRoute,InputSnapshotJson,TriggeredBy,CompletedAt)
  VALUES(@cid,@sid,@version,@rule,'COMPLETED',NULL,JSON_MODIFY(JSON_MODIFY(JSON_MODIFY(N'{"mode":"MANUAL_DOCUMENT_REVIEW","scope":"DOCUMENTS_ONLY","automatedRulesExecuted":false}','$.submissionId',@sid),'$.dataVersion',CONVERT(int,@version)),'$.items',JSON_QUERY(@items)),@uid,SYSUTCDATETIME());
  SET @eid=SCOPE_IDENTITY();
  INSERT ins.EvaluationDocument(EvaluationRunId,ClaimId,DocumentFileId,EffectiveFieldsJson)
  SELECT @eid,@cid,DocumentFileId,N'{}' FROM ins.SubmissionDocument WHERE SubmissionId=@sid;
  INSERT ins.StaffDecision(ClaimId,EvaluationRunId,ActionCode,Reason,CustomerMessage,DecidedBy)
  VALUES(@cid,@eid,'REQUEST_INFO',@note,@message,@uid);
  SET @did=SCOPE_IDENTITY();
  -- Keep previous instructions as history; only the newest request remains open.
  UPDATE ins.SupplementRequest SET StatusCode='CANCELLED' WHERE ClaimId=@cid AND StatusCode='OPEN';
  INSERT ins.SupplementRequest(ClaimId,StaffDecisionId) VALUES(@cid,@did);
  SET @rid=SCOPE_IDENTITY();
  INSERT ins.SupplementItem(SupplementRequestId,DocumentTypeCode,IssueCode,Instruction)
  SELECT @rid,DocumentTypeCode,IssueCode,Instruction FROM OPENJSON(@items) WITH(DocumentTypeCode varchar(30),IssueCode varchar(80),Instruction nvarchar(1000));
  UPDATE ins.Claim SET WorkflowStatus='PENDING_INFO',UpdatedAt=SYSUTCDATETIME() WHERE ClaimId=@cid;
  INSERT ins.NotificationOutbox(ClaimId,RecipientUserId,EventKey,ChannelCode,Title,Body,DeliveryStatus,SentAt)
  VALUES(@cid,@customer,@eventkey,'PORTAL',N'Yêu cầu bổ sung chứng từ',@message,'SENT',SYSUTCDATETIME());
  INSERT ins.ClaimEvent(ClaimId,ActorUserId,EventType,FromStatus,ToStatus,ReferenceType,ReferenceId,DetailsJson)
  VALUES(@cid,@uid,'STAFF_REQUESTED_INFO',@status,'PENDING_INFO','SupplementRequest',@rid,@details);
  COMMIT;`,{number,uid:user.id,version:body.version,note,message,request:body.requestId,eventkey:'STAFF_INFO:'+body.requestId,items:JSON.stringify(checklist),details:JSON.stringify({note,items:checklist})});
 }catch(e){if(/Claim changed|Invalid document category/.test(e.message))fail('Hồ sơ vừa thay đổi hoặc loại chứng từ không hợp lệ. Hãy tải lại dữ liệu.',409);throw e;}
 return {ok:true};
}
module.exports={detail,supplement};
