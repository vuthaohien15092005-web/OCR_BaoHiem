'use strict';
const {query}=require('./db');
const {fail}=require('./claims');
const {activeFile,effectiveFields}=require('./active-files');
const billEvidenceVersion='2';
const logic=require('./rule-logic'),tax=require('./mock-tax');
// Active evidence for open claims, and the exact invoice snapshots used for successful payments.
const otherInvoices=`SELECT c.ClaimId,c.ClaimNumber,c.WorkflowStatus,d.DocumentFileId,CAST(NULL AS bigint) MatchedSnapshotId,
 MAX(CASE WHEN f.FieldCode='TEMPLATE_NUMBER' THEN f.NormalizedValue END) TemplateNumber,
 MAX(CASE WHEN f.FieldCode='SERIES' THEN f.NormalizedValue END) Series,
 MAX(CASE WHEN f.FieldCode='INVOICE_NUMBER' THEN f.NormalizedValue END) InvoiceNumber,
 MAX(CASE WHEN f.FieldCode='SELLER_TAX_CODE' THEN f.NormalizedValue END) SellerTaxCode
 FROM ins.Claim c
 CROSS APPLY(SELECT TOP(1) SubmissionId FROM ins.ClaimSubmission WHERE ClaimId=c.ClaimId ORDER BY SubmissionNo DESC)s
 JOIN ins.SubmissionDocument sd ON sd.SubmissionId=s.SubmissionId
 JOIN ins.DocumentFile d ON d.DocumentFileId=sd.DocumentFileId AND d.DocumentTypeCode='INVOICE'
 CROSS APPLY(SELECT TOP(1) * FROM ins.ExtractionRun WHERE DocumentFileId=d.DocumentFileId ORDER BY ExtractionRunId DESC)e
 JOIN ins.ExtractedField ef ON ef.ExtractionRunId=e.ExtractionRunId
 OUTER APPLY(SELECT TOP(1) NewValue,FieldCorrectionId FROM ins.FieldCorrection WHERE ExtractedFieldId=ef.ExtractedFieldId ORDER BY FieldCorrectionId DESC)fc
 CROSS APPLY(SELECT ef.FieldCode,CASE WHEN fc.FieldCorrectionId IS NOT NULL THEN fc.NewValue ELSE ef.NormalizedValue END NormalizedValue)f
 WHERE NOT EXISTS(SELECT 1 FROM OPENJSON(e.RawResultJson,'$.fields') WITH(code varchar(60),alternatives nvarchar(max) AS JSON) a WHERE a.code=ef.FieldCode AND (SELECT COUNT(*) FROM OPENJSON(a.alternatives))>1 AND fc.FieldCorrectionId IS NULL) AND c.ClaimId<>@cid AND c.WorkflowStatus NOT IN('PAID','REJECTED','DRAFT') AND ${activeFile('d','s.SubmissionId')} AND e.StatusCode='SUCCEEDED' AND ef.ValueStatus<>'INVALID'
 GROUP BY c.ClaimId,c.ClaimNumber,c.WorkflowStatus,d.DocumentFileId
 HAVING COUNT(DISTINCT CASE WHEN f.FieldCode='TEMPLATE_NUMBER' THEN f.NormalizedValue END)=1
 AND COUNT(DISTINCT CASE WHEN f.FieldCode='SERIES' THEN f.NormalizedValue END)=1
 AND COUNT(DISTINCT CASE WHEN f.FieldCode='INVOICE_NUMBER' THEN f.NormalizedValue END)=1
 AND COUNT(DISTINCT CASE WHEN f.FieldCode='SELLER_TAX_CODE' THEN f.NormalizedValue END)=1
 UNION
 SELECT c.ClaimId,c.ClaimNumber,'PAID',i.DocumentFileId,i.InvoiceSnapshotId,i.TemplateNumber,i.Series,i.InvoiceNumber,i.SellerTaxCode
 FROM ins.PaymentAttempt p JOIN ins.Settlement st ON st.SettlementId=p.SettlementId
 JOIN ins.StaffDecision d ON d.StaffDecisionId=st.ConditionDecisionId
 JOIN ins.InvoiceSnapshot i ON i.EvaluationRunId=d.EvaluationRunId
 JOIN ins.Claim c ON c.ClaimId=p.ClaimId
 WHERE p.StatusCode='SUCCEEDED' AND c.ClaimId<>@cid`;

const matchingInvoice=`UPPER(LTRIM(RTRIM(i.TemplateNumber))) COLLATE Latin1_General_100_BIN2=UPPER(LTRIM(RTRIM(o.TemplateNumber))) COLLATE Latin1_General_100_BIN2 AND
 UPPER(LTRIM(RTRIM(i.Series))) COLLATE Latin1_General_100_BIN2=UPPER(LTRIM(RTRIM(o.Series))) COLLATE Latin1_General_100_BIN2 AND
 UPPER(LTRIM(RTRIM(i.InvoiceNumber))) COLLATE Latin1_General_100_BIN2=UPPER(LTRIM(RTRIM(o.InvoiceNumber))) COLLATE Latin1_General_100_BIN2 AND
 UPPER(LTRIM(RTRIM(i.SellerTaxCode))) COLLATE Latin1_General_100_BIN2=UPPER(LTRIM(RTRIM(o.SellerTaxCode))) COLLATE Latin1_General_100_BIN2
 AND LEN(i.TemplateNumber)>0 AND LEN(i.Series)>0 AND LEN(i.InvoiceNumber)>0 AND LEN(i.SellerTaxCode)>0`;
async function evaluate(number,user=null,options={}){
 if(user&&!['STAFF','ASSESSOR','ADMIN'].includes(user.role))fail('Chỉ nhân viên thẩm định được chạy bộ quy tắc.',403);
 const sets=await query(`DECLARE @cid bigint=(SELECT ClaimId FROM ins.Claim WHERE ClaimNumber=@number),@sid bigint,@set int;
 IF @cid IS NULL THROW 52301,'Claim not found',1;
 SELECT TOP(1) @sid=SubmissionId FROM ins.ClaimSubmission WHERE ClaimId=@cid ORDER BY SubmissionNo DESC;
 SELECT TOP(1) @set=RuleSetId FROM ins.RuleSet WHERE VersionCode='DEMO_RULES_V6_DOCUMENTS' AND IsPublished=1 ORDER BY RuleSetId DESC;
 IF @set IS NULL THROW 52302,'Rules migration required',1;
 SELECT c.ClaimId,c.CurrentDataVersion,c.WorkflowStatus,s.* FROM ins.Claim c JOIN ins.ClaimSubmission s ON s.SubmissionId=@sid WHERE c.ClaimId=@cid;
 SELECT p.*,m.PolicyId MemberPolicyId,m.MemberNumber,m.CoverageStart,m.CoverageEnd,pe.FullName InsuredName,pe.IdentityNumber,
 (SELECT TOP(1) StatusCode FROM ins.PolicyStatusPeriod ps WHERE ps.PolicyId=p.PolicyId AND ps.ValidFrom<=COALESCE(s.VisitDate,s.AdmissionDate) AND (ps.ValidTo IS NULL OR ps.ValidTo>=COALESCE(s.VisitDate,s.AdmissionDate)) ORDER BY ps.ValidFrom DESC) StatusAtEvent
 FROM ins.Claim c JOIN ins.Policy p ON p.PolicyId=c.PolicyId LEFT JOIN ins.PolicyMember m ON m.PolicyMemberId=c.PolicyMemberId LEFT JOIN ins.Person pe ON pe.PersonId=m.PersonId JOIN ins.ClaimSubmission s ON s.SubmissionId=@sid WHERE c.ClaimId=@cid;
 SELECT * FROM ins.RuleSet WHERE RuleSetId=@set;
 SELECT * FROM ins.RuleDefinition WHERE RuleSetId=@set;
 SELECT r.*,d.IsChronic FROM ins.RuleDisease r JOIN ins.DiseaseCode d ON d.DiseaseCode=r.DiseaseCode WHERE RuleSetId=@set;
 SELECT h.* FROM ins.HealthDeclaration h JOIN ins.Claim c ON c.PolicyMemberId=h.PolicyMemberId WHERE c.ClaimId=@cid;
 SELECT d.DocumentFileId,d.DocumentTypeCode,d.OriginalFileName,CONVERT(varchar(64),d.Sha256,2) ContentHash,e.ExtractionRunId,e.StatusCode,LEFT(e.RawText,30000) RawText,
 CASE WHEN ${activeFile('d','@sid')} THEN 0 ELSE 1 END Superseded,
 CASE WHEN EXISTS(SELECT 1 FROM ins.ExtractedLineItem li WHERE li.ExtractionRunId=e.ExtractionRunId) THEN 1 ELSE 0 END HasLines FROM ins.SubmissionDocument sd JOIN ins.DocumentFile d ON d.DocumentFileId=sd.DocumentFileId
 OUTER APPLY(SELECT TOP(1) ExtractionRunId,StatusCode,RawText FROM ins.ExtractionRun WHERE DocumentFileId=d.DocumentFileId ORDER BY ExtractionRunId DESC)e WHERE sd.SubmissionId=@sid;
 ${effectiveFields};
 `+otherInvoices+`;
 SELECT * FROM ins.DocumentRequirement WHERE RuleSetId=@set AND TreatmentType=(SELECT TreatmentType FROM ins.ClaimSubmission WHERE SubmissionId=@sid);`,{number}).catch(e=>{if(/Claim not found/.test(e.message))fail('Không tìm thấy hồ sơ.',404);throw e;});
 const s=sets[0][0];
 if(options.expectedVersion!=null&&s.DataVersion!==options.expectedVersion)fail('Phiên bản hồ sơ đã thay đổi.',409);
 if(!['SUBMITTED','PROCESSING','MANUAL_REVIEW','AUTO_REJECTED','PENDING_INFO','PAYMENT_SETTLEMENT'].includes(s.WorkflowStatus))fail('Hồ sơ đã hoàn tất hoặc đã chuyển sang xác định tiền.',409);
 const docs=sets[6].map(d=>({...d,fields:sets[7].filter(f=>f.DocumentFileId===d.DocumentFileId)}));
 const active=logic.activeDocuments(docs);
 if(active.some(d=>['RUNNING','QUEUED'].includes(d.StatusCode)))fail('OCR đang chạy. Hãy chờ đọc xong chứng từ.',409);
 // Every file is still recorded on the evaluation (staleness checks), but superseded ones are not judged or summed.
 const invoices=logic.invoiceBills(active.filter(d=>d.DocumentTypeCode==='INVOICE')).map(b=>b.snapshot);
 const duplicates=sets[8].filter(o=>invoices.some(i=>logic.sameInvoice(i,o))).map(o=>({number:o.ClaimNumber,status:o.WorkflowStatus}));
 const taxes=await Promise.all(invoices.map(async i=>({...await tax.verify(i),DocumentFileId:i.DocumentFileId})));
 const input={submission:s,policy:sets[1][0],ruleset:sets[2][0],definitions:sets[3],diseases:sets[4],health:sets[5],docs,duplicates,tax:taxes,requirements:sets[9]};
 const result=logic.assess(input);
 const saved=await query(`SET XACT_ABORT ON;BEGIN TRANSACTION;
 DECLARE @lock int,@cid bigint,@status varchar(30),@eid bigint,@set int=@ruleset,@route varchar(30),@issue varchar(80),@customer bigint;
 EXEC @lock=sys.sp_getapplock @Resource='CLAIMDESK_RULES',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;
 IF @lock<0 THROW 52303,'Rules busy',1;
 SELECT @cid=ClaimId,@status=WorkflowStatus,@customer=CustomerUserId FROM ins.Claim WITH(UPDLOCK,HOLDLOCK) WHERE ClaimNumber=@number AND CurrentDataVersion=@version;
 IF @cid IS NULL OR @status NOT IN('SUBMITTED','PROCESSING','MANUAL_REVIEW','AUTO_REJECTED','PENDING_INFO','PAYMENT_SETTLEMENT') THROW 52304,'Claim changed',1;
 IF EXISTS(SELECT 1 FROM OPENJSON(@docs) WITH(DocumentFileId bigint,ExtractionRunId bigint) d
 OUTER APPLY(SELECT TOP(1) ExtractionRunId FROM ins.ExtractionRun WHERE DocumentFileId=d.DocumentFileId ORDER BY ExtractionRunId DESC)e
 WHERE ISNULL(d.ExtractionRunId,0)<>ISNULL(e.ExtractionRunId,0)) THROW 52304,'Claim changed',1;
 IF EXISTS(SELECT 1 FROM ins.FieldCorrection fc JOIN ins.ExtractedField ef ON ef.ExtractedFieldId=fc.ExtractedFieldId JOIN ins.ExtractionRun e ON e.ExtractionRunId=ef.ExtractionRunId
 JOIN ins.SubmissionDocument sd ON sd.DocumentFileId=e.DocumentFileId AND sd.SubmissionId=@sid
 WHERE fc.FieldCorrectionId>COALESCE((SELECT MAX(FieldCorrectionId) FROM OPENJSON(@fields) WITH(FieldCorrectionId bigint)),0)) THROW 52304,'Claim changed',1;
 INSERT ins.EvaluationRun(ClaimId,SubmissionId,DataVersion,RuleSetId,InputSnapshotJson,TriggeredBy)
 VALUES(@cid,@sid,@version,@set,@snapshot,@actor); SET @eid=SCOPE_IDENTITY();
 INSERT ins.EvaluationDocument(EvaluationRunId,ClaimId,DocumentFileId,ExtractionRunId,EffectiveFieldsJson)
 SELECT @eid,@cid,DocumentFileId,ExtractionRunId,fields FROM OPENJSON(@docs) WITH(DocumentFileId bigint,ExtractionRunId bigint,fields nvarchar(max) AS JSON);
 INSERT ins.EvaluationResult(EvaluationRunId,RuleSetId,RuleCode,Outcome,Details,EvidenceJson)
 SELECT @eid,@set,code,outcome,details,evidence FROM OPENJSON(@checks) WITH(code varchar(40),outcome varchar(20),details nvarchar(2000),evidence nvarchar(max) AS JSON);
 INSERT ins.ComparisonResult(EvaluationRunId,FieldCode,LeftSource,LeftValue,RightSource,RightValue,ResultCode,Explanation)
 SELECT @eid,code,leftSource,[left],rightSource,[right],result,N'Đối chiếu theo bộ quy tắc '+@rulesVersion+N'; không dùng điểm tin cậy OCR.'
 FROM OPENJSON(@comparisons) WITH(code varchar(60),leftSource varchar(30),[left] nvarchar(2000),rightSource varchar(30),[right] nvarchar(2000),result varchar(15));
 INSERT ins.InvoiceSnapshot(EvaluationRunId,ClaimId,DocumentFileId,TemplateNumber,Series,InvoiceNumber,SellerTaxCode,InvoiceDate,SellerName,PatientName,TotalAmount,LookupCode)
 SELECT @eid,@cid,DocumentFileId,TemplateNumber,Series,InvoiceNumber,SellerTaxCode,TRY_CONVERT(date,InvoiceDate),SellerName,PatientName,TRY_CONVERT(decimal(19,2),TotalAmount),LookupCode
 FROM OPENJSON(@invoices) WITH(DocumentFileId bigint,TemplateNumber varchar(40),Series varchar(40),InvoiceNumber varchar(60),SellerTaxCode varchar(30),InvoiceDate varchar(10),SellerName nvarchar(250),PatientName nvarchar(150),TotalAmount varchar(40),LookupCode varchar(150));
 INSERT ins.TaxVerification(InvoiceSnapshotId,StatusCode,ResponseJson)
 SELECT i.InvoiceSnapshotId,t.status,t.response FROM OPENJSON(@tax) WITH(DocumentFileId bigint,status varchar(20),response nvarchar(max) '$' AS JSON)t
 JOIN ins.InvoiceSnapshot i ON i.EvaluationRunId=@eid AND i.DocumentFileId=t.DocumentFileId;
 -- Recheck duplicates inside the serialization lock: never trust a stale client/JS decision.
 SELECT * INTO #other FROM (`+otherInvoices+`)o;
 SELECT DISTINCT i.InvoiceSnapshotId,o.ClaimId,o.ClaimNumber,o.WorkflowStatus,o.DocumentFileId,o.MatchedSnapshotId INTO #matches
 FROM ins.InvoiceSnapshot i JOIN #other o ON `+matchingInvoice+`
 WHERE i.EvaluationRunId=@eid;
 DELETE openMatch FROM #matches openMatch WHERE openMatch.WorkflowStatus<>'PAID' AND EXISTS(
  SELECT 1 FROM #matches paidMatch WHERE paidMatch.WorkflowStatus='PAID'
   AND paidMatch.InvoiceSnapshotId=openMatch.InvoiceSnapshotId AND paidMatch.ClaimId=openMatch.ClaimId);
 UPDATE ins.EvaluationResult SET Outcome=CASE WHEN EXISTS(SELECT 1 FROM #matches WHERE WorkflowStatus='PAID') THEN 'FAIL' WHEN @complete=1 THEN 'PASS' ELSE 'UNKNOWN' END,
 Details=CASE WHEN EXISTS(SELECT 1 FROM #matches WHERE WorkflowStatus='PAID') THEN N'Hóa đơn trùng hồ sơ đã chi trả.' WHEN @complete=1 THEN N'Không trùng hóa đơn hồ sơ đã chi trả.' ELSE N'Chưa đủ bốn khóa để kiểm tra trùng.' END,
 EvidenceJson=(SELECT ClaimNumber,WorkflowStatus,DocumentFileId FROM #matches WHERE WorkflowStatus='PAID' FOR JSON PATH)
 WHERE EvaluationRunId=@eid AND RuleCode='R4_1';
 UPDATE ins.EvaluationResult SET Outcome=CASE WHEN EXISTS(SELECT 1 FROM #matches WHERE WorkflowStatus<>'PAID') THEN 'FAIL' WHEN @complete=1 THEN 'PASS' ELSE 'UNKNOWN' END,
 Details=CASE WHEN EXISTS(SELECT 1 FROM #matches WHERE WorkflowStatus<>'PAID') THEN N'Hóa đơn trùng hồ sơ khác đang xử lý; chuyển nhân viên kiểm tra.' WHEN @complete=1 THEN N'Không trùng hồ sơ khác đang xử lý.' ELSE N'Chưa đủ bốn khóa để kiểm tra trùng.' END,
 EvidenceJson=(SELECT ClaimNumber,WorkflowStatus,DocumentFileId FROM #matches WHERE WorkflowStatus<>'PAID' FOR JSON PATH)
 WHERE EvaluationRunId=@eid AND RuleCode='R4_1_OPEN';
 INSERT ins.DuplicateMatch(InvoiceSnapshotId,MatchedInvoiceSnapshotId,MatchedClaimStatus,MatchBasisJson)
 SELECT DISTINCT m.InvoiceSnapshotId,COALESCE(m.MatchedSnapshotId,old.InvoiceSnapshotId),m.WorkflowStatus,N'{"keys":["TemplateNumber","Series","InvoiceNumber","SellerTaxCode"]}'
 FROM #matches m OUTER APPLY(SELECT TOP(1) i.InvoiceSnapshotId FROM ins.InvoiceSnapshot i JOIN ins.EvaluationRun e ON e.EvaluationRunId=i.EvaluationRunId JOIN ins.Claim c ON c.ClaimId=i.ClaimId
 WHERE m.MatchedSnapshotId IS NULL AND i.ClaimId=m.ClaimId AND i.DocumentFileId=m.DocumentFileId
 ORDER BY CASE WHEN e.DataVersion=c.CurrentDataVersion THEN 0 ELSE 1 END,i.InvoiceSnapshotId DESC)old
 WHERE COALESCE(m.MatchedSnapshotId,old.InvoiceSnapshotId) IS NOT NULL;
 SELECT TOP(1) @route=d.FailureRoute,@issue=d.FailureCode FROM ins.EvaluationResult r JOIN ins.RuleDefinition d ON d.RuleSetId=r.RuleSetId AND d.RuleCode=r.RuleCode
 WHERE r.EvaluationRunId=@eid AND r.Outcome='FAIL' ORDER BY d.Priority,d.RuleCode;
 IF @route IS NULL BEGIN
  SET @route='MANUAL_REVIEW';
  IF EXISTS(SELECT 1 FROM ins.EvaluationResult WHERE EvaluationRunId=@eid AND Outcome IN('UNKNOWN','ERROR')) SET @issue='REVIEW_INCOMPLETE_DATA';
 END;
 IF @route='AUTO_REJECTED' AND EXISTS(SELECT 1 FROM ins.PaymentAttempt WHERE ClaimId=@cid AND StatusCode='SUCCEEDED')
  SET @route='MANUAL_REVIEW';
 UPDATE ins.EvaluationRun SET StatusCode='COMPLETED',AutoRoute=@route,PrimaryIssueCode=@issue,CompletedAt=SYSUTCDATETIME() WHERE EvaluationRunId=@eid;
 -- An already open staff supplement request remains authoritative until the customer replies.
 DECLARE @target varchar(30)=CASE WHEN @status='PENDING_INFO' AND EXISTS(SELECT 1 FROM ins.SupplementRequest WHERE ClaimId=@cid AND StatusCode='OPEN') THEN 'PENDING_INFO' ELSE @route END;
 UPDATE ins.Claim SET WorkflowStatus=@target,SettlementStage=NULL,UpdatedAt=SYSUTCDATETIME() WHERE ClaimId=@cid;
 INSERT ins.ClaimEvent(ClaimId,ActorUserId,EventType,FromStatus,ToStatus,ReferenceType,ReferenceId,DetailsJson)
 VALUES(@cid,@actor,'RULES_EVALUATED',@status,@target,'EvaluationRun',@eid,JSON_MODIFY(N'{"automatedRulesExecuted":true,"taxSource":"MOCK","confidenceRouting":false}','$.ruleset',@rulesVersion));
 IF @target='PENDING_INFO' AND NOT EXISTS(SELECT 1 FROM ins.SupplementRequest WHERE ClaimId=@cid AND StatusCode='OPEN') BEGIN
  DECLARE @message nvarchar(2000)=N'Vui lòng kiểm tra và bổ sung chứng từ: '+COALESCE((SELECT STRING_AGG(CONVERT(nvarchar(max),r.Details),CHAR(10)) FROM ins.EvaluationResult r JOIN ins.RuleDefinition d ON d.RuleSetId=r.RuleSetId AND d.RuleCode=r.RuleCode WHERE r.EvaluationRunId=@eid AND r.Outcome='FAIL' AND d.FailureRoute='PENDING_INFO'),N'Cần bổ sung chứng từ.');
  INSERT ins.NotificationOutbox(ClaimId,RecipientUserId,EventKey,ChannelCode,Title,Body,DeliveryStatus,SentAt)
  VALUES(@cid,@customer,'AUTO_INFO:'+CONVERT(varchar(30),@eid),'PORTAL',N'Yêu cầu bổ sung từ kiểm tra chứng từ',LEFT(@message,2000),'SENT',SYSUTCDATETIME());
 END;
 SELECT @eid EvaluationRunId,@target WorkflowStatus,@issue PrimaryIssueCode;
 COMMIT;`,{number,version:s.DataVersion,sid:s.SubmissionId,ruleset:input.ruleset.RuleSetId,actor:user?.id||null,
 rulesVersion:input.ruleset.VersionCode,snapshot:JSON.stringify({mode:'AUTOMATED_RULES',automatedRulesExecuted:true,confidenceRouting:false,rulesEngineVersion:'1.4-bill-evidence',billEvidenceVersion,billIssue:result.billIssue,nameMatching:'ACCENT_INSENSITIVE',...input}),
 docs:JSON.stringify(docs),fields:JSON.stringify(sets[7]),checks:JSON.stringify(result.checks),comparisons:JSON.stringify(result.comparisons),invoices:JSON.stringify(result.invoices),tax:JSON.stringify(taxes),
 complete:invoices.length&&invoices.every(i=>tax.keys.every(k=>i[k]))?1:0}).catch(e=>{if(/Claim changed|Rules busy/.test(e.message))fail('Hồ sơ vừa thay đổi hoặc đang được xử lý. Hãy tải lại rồi đối chiếu lại.',409);throw e;});
 return saved[0][0];
}
module.exports={evaluate,otherInvoices,matchingInvoice,billEvidenceVersion};
