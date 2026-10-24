-- Workflow helpers, not the OCR engine and not a full insurance rules engine.
-- The backend writes one EvaluationResult for EVERY RuleDefinition, then calls usp_ApplyRouting.
-- Every call uses an authenticated staff identity supplied by the backend, never a browser-trusted UserId.
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO
CREATE OR ALTER VIEW ins.vw_StaffQueue AS
SELECT c.ClaimId, c.ClaimNumber, c.WorkflowStatus, c.SettlementStage,
 CASE c.WorkflowStatus WHEN 'AUTO_REJECTED' THEN 1 WHEN 'PENDING_INFO' THEN 2
 WHEN 'MANUAL_REVIEW' THEN 3 WHEN 'PAYMENT_SETTLEMENT' THEN 4 ELSE NULL END AS TabNumber,
 c.CustomerUserId, c.AssignedStaffId, c.CurrentDataVersion, c.RowVer,
 s.DeclaredFullName, s.DeclaredPolicyNumber, s.TreatmentType, s.ClaimAmount,
 s.SubmittedAt, e.EvaluationRunId, e.AutoRoute, e.PrimaryIssueCode,
 (SELECT COUNT(*) FROM ins.EvaluationResult r WHERE r.EvaluationRunId=e.EvaluationRunId AND r.Outcome IN ('FAIL','UNKNOWN','ERROR')) AS IssueCount
FROM ins.Claim c
OUTER APPLY (SELECT TOP (1) * FROM ins.ClaimSubmission s WHERE s.ClaimId=c.ClaimId ORDER BY s.SubmissionNo DESC) s
OUTER APPLY (SELECT TOP (1) e.* FROM ins.EvaluationRun e WHERE e.ClaimId=c.ClaimId
 AND e.DataVersion=c.CurrentDataVersion AND e.SubmissionId=s.SubmissionId AND e.StatusCode='COMPLETED'
 ORDER BY e.EvaluationRunId DESC) e;
GO
CREATE OR ALTER VIEW ins.vw_CustomerClaim AS
SELECT c.ClaimId,c.ClaimNumber,c.CustomerUserId,c.CreatedAt,c.UpdatedAt,
 CASE WHEN c.WorkflowStatus='REJECTED' THEN 'REJECTED'
 WHEN c.WorkflowStatus='PAID' THEN 'APPROVED'
 WHEN c.WorkflowStatus='PAYMENT_SETTLEMENT' THEN 'APPROVED'
 WHEN c.WorkflowStatus='PENDING_INFO' AND EXISTS
 (SELECT 1 FROM ins.SupplementRequest sr WHERE sr.ClaimId=c.ClaimId AND sr.StatusCode='OPEN') THEN 'NEEDS_INFO'
 ELSE 'PROCESSING' END AS CustomerStatus,
 CASE WHEN c.WorkflowStatus='PAID' THEN CAST(1 AS bit) ELSE CAST(0 AS bit) END AS IsPaid
FROM ins.Claim c WHERE c.WorkflowStatus<>'DRAFT';
GO
CREATE OR ALTER PROCEDURE ins.usp_ApplyRouting @EvaluationRunId bigint
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 BEGIN TRY
  BEGIN TRANSACTION;
  DECLARE @ClaimId bigint,@Version int,@SubmissionId bigint,@SetId int,@Status varchar(30),@CurrentVersion int,
    @RunStatus varchar(15),@Route varchar(30),@Issue varchar(80),@Priority tinyint;
  SELECT @ClaimId=ClaimId FROM ins.EvaluationRun WHERE EvaluationRunId=@EvaluationRunId;
  SELECT @CurrentVersion=CurrentDataVersion,@Status=WorkflowStatus FROM ins.Claim WITH(UPDLOCK,HOLDLOCK) WHERE ClaimId=@ClaimId;
  SELECT @Version=DataVersion,@SubmissionId=SubmissionId,@SetId=RuleSetId,@RunStatus=StatusCode FROM ins.EvaluationRun WHERE EvaluationRunId=@EvaluationRunId;
  IF @ClaimId IS NULL THROW 51100,'Evaluation not found.',1;
  IF @Version<>@CurrentVersion THROW 51101,'Evaluation is stale. Run checks again.',1;
  IF @SubmissionId<>(SELECT TOP(1) SubmissionId FROM ins.ClaimSubmission WHERE ClaimId=@ClaimId ORDER BY SubmissionNo DESC)
    THROW 51102,'Evaluation does not use the current submission.',1;
  IF @RunStatus='COMPLETED' BEGIN COMMIT; RETURN; END;
  IF @RunStatus<>'RUNNING' THROW 51103,'Only a running evaluation may be finalized.',1;
  IF @Status IN ('REJECTED','PAID','PAYMENT_SETTLEMENT') THROW 51104,'Claim is closed or already condition-approved.',1;
  IF NOT EXISTS(SELECT 1 FROM ins.RuleDefinition WHERE RuleSetId=@SetId)
    THROW 51105,'Empty ruleset.',1;
  IF EXISTS(SELECT 1 FROM ins.RuleDefinition d WHERE d.RuleSetId=@SetId AND NOT EXISTS
   (SELECT 1 FROM ins.EvaluationResult r WHERE r.EvaluationRunId=@EvaluationRunId AND r.RuleCode=d.RuleCode))
    THROW 51106,'Every configured rule needs an outcome, including NOT_APPLICABLE.',1;

  -- Full priority: unreadable/missing documents first, hard failures second, review third.
  SELECT TOP(1) @Route=d.FailureRoute,@Issue=d.FailureCode,@Priority=d.Priority
  FROM ins.EvaluationResult r JOIN ins.RuleDefinition d ON d.RuleSetId=r.RuleSetId AND d.RuleCode=r.RuleCode
  WHERE r.EvaluationRunId=@EvaluationRunId AND
   (r.Outcome='FAIL' OR (d.Priority=1 AND r.Outcome IN ('UNKNOWN','ERROR')))
  ORDER BY d.Priority,d.RuleCode;
  IF @Route IS NULL
  BEGIN
   SET @Route='MANUAL_REVIEW';
   SET @Issue=CASE WHEN EXISTS(SELECT 1 FROM ins.EvaluationResult WHERE EvaluationRunId=@EvaluationRunId AND Outcome IN ('UNKNOWN','ERROR'))
     THEN 'REVIEW_INCOMPLETE_CHECKS' ELSE 'REVIEW_STANDARD' END;
  END;
  UPDATE ins.EvaluationRun SET StatusCode='COMPLETED',AutoRoute=@Route,PrimaryIssueCode=@Issue,CompletedAt=SYSUTCDATETIME() WHERE EvaluationRunId=@EvaluationRunId;
  UPDATE ins.Claim SET WorkflowStatus=@Route,SettlementStage=NULL,UpdatedAt=SYSUTCDATETIME() WHERE ClaimId=@ClaimId;
  INSERT ins.ClaimEvent(ClaimId,EventType,FromStatus,ToStatus,ReferenceType,ReferenceId)
    VALUES(@ClaimId,'AUTO_ROUTED',@Status,@Route,'EvaluationRun',@EvaluationRunId);
  -- No rejection/supplement notification here: staff must confirm first.
  COMMIT;
 END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK; THROW; END CATCH
END;
GO
CREATE OR ALTER PROCEDURE ins.usp_StaffAction
 @ClaimId bigint,@EvaluationRunId bigint,@ActorUserId bigint,@ActionCode varchar(30),
 @Reason nvarchar(2000),@CustomerMessage nvarchar(2000)=NULL,@ItemsJson nvarchar(max)=NULL
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 BEGIN TRY
  BEGIN TRANSACTION;
  DECLARE @Status varchar(30),@Version int,@Customer bigint,@ToStatus varchar(30),@DecisionId bigint,@RequestId bigint;
  IF NOT EXISTS(SELECT 1 FROM ins.AppUser WHERE UserId=@ActorUserId AND IsEnabled=1 AND RoleCode IN ('STAFF','ASSESSOR','ADMIN'))
    THROW 51200,'An enabled review staff account is required.',1;
  SELECT @Status=WorkflowStatus,@Version=CurrentDataVersion,@Customer=CustomerUserId
    FROM ins.Claim WITH(UPDLOCK,HOLDLOCK) WHERE ClaimId=@ClaimId;
  IF @Status IS NULL THROW 51201,'Claim not found.',1;
  IF NULLIF(LTRIM(RTRIM(@Reason)),N'') IS NULL THROW 51202,'A reason is required.',1;
  IF NOT EXISTS(SELECT 1 FROM ins.EvaluationRun WHERE EvaluationRunId=@EvaluationRunId AND ClaimId=@ClaimId AND DataVersion=@Version AND StatusCode='COMPLETED')
    THROW 51203,'A completed evaluation of current data is required.',1;
  IF @EvaluationRunId<>(SELECT MAX(EvaluationRunId) FROM ins.EvaluationRun WHERE ClaimId=@ClaimId AND DataVersion=@Version AND StatusCode='COMPLETED')
    THROW 51204,'Use the latest completed evaluation.',1;
  IF NOT ((@Status='AUTO_REJECTED' AND @ActionCode IN ('CONFIRM_REJECTION','EXCEPTION_REVIEW'))
   OR (@Status='PENDING_INFO' AND @ActionCode='REQUEST_INFO')
   OR (@Status='MANUAL_REVIEW' AND @ActionCode IN ('APPROVE_CONDITIONS','REJECT_MANUAL')))
    THROW 51205,'Action is not allowed in this queue.',1;
  IF @ActionCode='REQUEST_INFO'
  BEGIN
   IF ISJSON(@ItemsJson)<>1 OR @ItemsJson IS NULL THROW 51206,'Supplement checklist JSON is required.',1;
   IF NOT EXISTS(SELECT 1 FROM OPENJSON(@ItemsJson)) THROW 51207,'Supplement checklist must not be empty.',1;
   IF EXISTS(SELECT 1 FROM OPENJSON(@ItemsJson) WITH(DocumentTypeCode varchar(30) '$.documentTypeCode', Instruction nvarchar(1000) '$.instruction', IssueCode varchar(80) '$.issueCode') j
      WHERE NOT EXISTS(SELECT 1 FROM ins.DocumentType d WHERE d.DocumentTypeCode=j.DocumentTypeCode) OR NULLIF(LTRIM(RTRIM(j.Instruction)),N'') IS NULL OR NULLIF(j.IssueCode,'') IS NULL)
    THROW 51208,'Invalid document type or missing checklist instructions.',1;
   IF EXISTS(SELECT 1 FROM ins.SupplementRequest WHERE ClaimId=@ClaimId AND StatusCode='OPEN')
    THROW 51209,'An open supplement request already exists.',1;
  END;
  IF @ActionCode IN ('CONFIRM_REJECTION','REJECT_MANUAL','REQUEST_INFO') AND NULLIF(LTRIM(RTRIM(@CustomerMessage)),N'') IS NULL
    THROW 51210,'A customer-facing message is required.',1;
  SET @ToStatus=CASE @ActionCode WHEN 'EXCEPTION_REVIEW' THEN 'MANUAL_REVIEW' WHEN 'REQUEST_INFO' THEN 'PENDING_INFO'
    WHEN 'APPROVE_CONDITIONS' THEN 'PAYMENT_SETTLEMENT' ELSE 'REJECTED' END;
  INSERT ins.StaffDecision(ClaimId,EvaluationRunId,ActionCode,Reason,CustomerMessage,DecidedBy)
    VALUES(@ClaimId,@EvaluationRunId,@ActionCode,@Reason,@CustomerMessage,@ActorUserId);
  SET @DecisionId=CONVERT(bigint,SCOPE_IDENTITY());
  UPDATE ins.Claim SET WorkflowStatus=@ToStatus,SettlementStage=CASE WHEN @ActionCode='APPROVE_CONDITIONS' THEN 'WAITING_AMOUNT_ENTRY' ELSE NULL END,
    UpdatedAt=SYSUTCDATETIME() WHERE ClaimId=@ClaimId;
  IF @ActionCode='REQUEST_INFO'
  BEGIN
   INSERT ins.SupplementRequest(ClaimId,StaffDecisionId) VALUES(@ClaimId,@DecisionId);
   SET @RequestId=CONVERT(bigint,SCOPE_IDENTITY());
   INSERT ins.SupplementItem(SupplementRequestId,DocumentTypeCode,IssueCode,Instruction)
    SELECT @RequestId,DocumentTypeCode,IssueCode,Instruction FROM OPENJSON(@ItemsJson)
    WITH(DocumentTypeCode varchar(30) '$.documentTypeCode',IssueCode varchar(80) '$.issueCode',Instruction nvarchar(1000) '$.instruction');
  END;
  INSERT ins.ClaimEvent(ClaimId,ActorUserId,EventType,FromStatus,ToStatus,ReferenceType,ReferenceId)
    VALUES(@ClaimId,@ActorUserId,@ActionCode,@Status,@ToStatus,'StaffDecision',@DecisionId);
  IF @ActionCode<>'EXCEPTION_REVIEW'
   INSERT ins.NotificationOutbox(ClaimId,RecipientUserId,EventKey,ChannelCode,Title,Body)
    VALUES(@ClaimId,@Customer,CONCAT('DECISION:',@DecisionId),'PORTAL',
     CASE @ActionCode WHEN 'REQUEST_INFO' THEN N'Yêu cầu bổ sung hồ sơ' WHEN 'APPROVE_CONDITIONS' THEN N'Hồ sơ đã được duyệt điều kiện' ELSE N'Kết quả xét duyệt hồ sơ' END,
     COALESCE(NULLIF(@CustomerMessage,N''),N'Hồ sơ đã được duyệt điều kiện và chuyển sang bước xác định số tiền.'));
  COMMIT;
  SELECT @DecisionId AS StaffDecisionId;
 END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK; THROW; END CATCH
END;
GO
CREATE OR ALTER PROCEDURE ins.usp_SaveSettlement
 @ClaimId bigint,@ActorUserId bigint,@ApprovedAmount decimal(19,2),@CalculationNote nvarchar(2000)
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 BEGIN TRY
  BEGIN TRANSACTION;
  DECLARE @Status varchar(30),@Stage varchar(30),@DecisionId bigint,@Version int,@SubmissionId bigint,@SettlementId bigint;
  IF NOT EXISTS(SELECT 1 FROM ins.AppUser WHERE UserId=@ActorUserId AND IsEnabled=1 AND RoleCode IN ('STAFF','FINANCE','ADMIN'))
    THROW 51300,'An enabled settlement staff account is required.',1;
  SELECT @Status=WorkflowStatus,@Stage=SettlementStage FROM ins.Claim WITH(UPDLOCK,HOLDLOCK) WHERE ClaimId=@ClaimId;
  IF @Status IS NULL OR @Status<>'PAYMENT_SETTLEMENT' OR @Stage NOT IN ('WAITING_AMOUNT_ENTRY','WAITING_PAYMENT_EXECUTION','PAYMENT_FAILED')
    THROW 51301,'Claim is not awaiting settlement.',1;
  IF @ApprovedAmount IS NULL OR @ApprovedAmount<=0 OR NULLIF(LTRIM(RTRIM(@CalculationNote)),N'') IS NULL
    THROW 51302,'Positive amount and calculation note are required.',1;
  IF EXISTS(SELECT 1 FROM ins.PaymentAttempt WHERE ClaimId=@ClaimId AND StatusCode IN ('CREATED','PROCESSING','UNKNOWN','SUCCEEDED'))
    THROW 51303,'Cannot change settlement with unresolved or successful payment.',1;
  SELECT TOP(1) @DecisionId=StaffDecisionId FROM ins.StaffDecision WHERE ClaimId=@ClaimId AND ActionCode='APPROVE_CONDITIONS' ORDER BY StaffDecisionId DESC;
  IF @DecisionId IS NULL THROW 51304,'Condition approval is required.',1;
  SELECT @Version=ISNULL(MAX(VersionNo),0)+1 FROM ins.Settlement WHERE ClaimId=@ClaimId;
  SELECT TOP(1) @SubmissionId=SubmissionId FROM ins.ClaimSubmission WHERE ClaimId=@ClaimId ORDER BY SubmissionNo DESC;
  UPDATE ins.Settlement SET IsCurrent=0 WHERE ClaimId=@ClaimId AND IsCurrent=1;
  INSERT ins.Settlement(ClaimId,ConditionDecisionId,VersionNo,ApprovedAmount,PayeeName,BankCode,BankName,BankAccountNumber,CalculationNote,EnteredBy)
   SELECT @ClaimId,@DecisionId,@Version,@ApprovedAmount,PayeeName,BankCode,BankName,BankAccountNumber,@CalculationNote,@ActorUserId
    FROM ins.ClaimSubmission WHERE SubmissionId=@SubmissionId;
  SET @SettlementId=CONVERT(bigint,SCOPE_IDENTITY());
  UPDATE ins.Claim SET SettlementStage='WAITING_PAYMENT_EXECUTION',UpdatedAt=SYSUTCDATETIME() WHERE ClaimId=@ClaimId;
  INSERT ins.ClaimEvent(ClaimId,ActorUserId,EventType,FromStatus,ToStatus,ReferenceType,ReferenceId)
   VALUES(@ClaimId,@ActorUserId,'SETTLEMENT_ENTERED',@Status,@Status,'Settlement',@SettlementId);
  COMMIT;
  SELECT @SettlementId AS SettlementId;
 END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK; THROW; END CATCH
END;
GO
CREATE OR ALTER PROCEDURE ins.usp_ExecuteMockPayment
 @ClaimId bigint,@ActorUserId bigint,@IdempotencyKey uniqueidentifier,@SimulateSuccess bit=1
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 BEGIN TRY
  BEGIN TRANSACTION;
  DECLARE @Status varchar(30),@Stage varchar(30),@Customer bigint,@SettlementId bigint,@AttemptId bigint,@ExistingClaimId bigint;
  IF NOT EXISTS(SELECT 1 FROM ins.AppUser WHERE UserId=@ActorUserId AND IsEnabled=1 AND RoleCode IN ('STAFF','FINANCE','ADMIN'))
    THROW 51400,'An enabled payment staff account is required.',1;
  IF @IdempotencyKey IS NULL OR @SimulateSuccess IS NULL THROW 51401,'Idempotency key and mock result are required.',1;
  SELECT @Status=WorkflowStatus,@Stage=SettlementStage,@Customer=CustomerUserId FROM ins.Claim WITH(UPDLOCK,HOLDLOCK) WHERE ClaimId=@ClaimId;
  SELECT @AttemptId=PaymentAttemptId,@ExistingClaimId=ClaimId FROM ins.PaymentAttempt WHERE IdempotencyKey=@IdempotencyKey;
  IF @AttemptId IS NOT NULL
  BEGIN
   IF @ExistingClaimId<>@ClaimId THROW 51402,'Idempotency key belongs to another claim.',1;
   COMMIT; SELECT * FROM ins.PaymentAttempt WHERE PaymentAttemptId=@AttemptId; RETURN;
  END;
  IF @Status IS NULL OR @Status<>'PAYMENT_SETTLEMENT' OR @Stage NOT IN ('WAITING_PAYMENT_EXECUTION','PAYMENT_FAILED')
    THROW 51403,'Claim is not ready for mock payment.',1;
  IF EXISTS(SELECT 1 FROM ins.PaymentAttempt WHERE ClaimId=@ClaimId AND StatusCode IN ('CREATED','PROCESSING','SUCCEEDED','UNKNOWN'))
    THROW 51404,'A payment is already successful or unresolved.',1;
  SELECT @SettlementId=SettlementId FROM ins.Settlement WHERE ClaimId=@ClaimId AND IsCurrent=1;
  IF @SettlementId IS NULL THROW 51405,'Settlement amount is missing.',1;
  INSERT ins.PaymentAttempt(ClaimId,SettlementId,IdempotencyKey,StatusCode,InitiatedBy)
    VALUES(@ClaimId,@SettlementId,@IdempotencyKey,'PROCESSING',@ActorUserId);
  SET @AttemptId=CONVERT(bigint,SCOPE_IDENTITY());
  -- LOCAL MOCK ONLY. There is no HTTP call, bank credential, or money transfer in this procedure.
  UPDATE ins.PaymentAttempt SET StatusCode=CASE WHEN @SimulateSuccess=1 THEN 'SUCCEEDED' ELSE 'FAILED' END,
   ProviderReference=CONCAT('MOCK-',@AttemptId),ResponseJson=CASE WHEN @SimulateSuccess=1 THEN N'{"mode":"MOCK","success":true}' ELSE N'{"mode":"MOCK","success":false}' END,
   CompletedAt=SYSUTCDATETIME() WHERE PaymentAttemptId=@AttemptId;
  UPDATE ins.Claim SET WorkflowStatus=CASE WHEN @SimulateSuccess=1 THEN 'PAID' ELSE 'PAYMENT_SETTLEMENT' END,
   SettlementStage=CASE WHEN @SimulateSuccess=1 THEN 'PAID_SUCCESS' ELSE 'PAYMENT_FAILED' END,UpdatedAt=SYSUTCDATETIME() WHERE ClaimId=@ClaimId;
  INSERT ins.ClaimEvent(ClaimId,ActorUserId,EventType,FromStatus,ToStatus,ReferenceType,ReferenceId)
    VALUES(@ClaimId,@ActorUserId,CASE WHEN @SimulateSuccess=1 THEN 'MOCK_PAYMENT_SUCCEEDED' ELSE 'MOCK_PAYMENT_FAILED' END,@Status,
     CASE WHEN @SimulateSuccess=1 THEN 'PAID' ELSE 'PAYMENT_SETTLEMENT' END,'PaymentAttempt',@AttemptId);
  IF @SimulateSuccess=1
   INSERT ins.NotificationOutbox(ClaimId,RecipientUserId,EventKey,ChannelCode,Title,Body)
    VALUES(@ClaimId,@Customer,CONCAT('PAID:',@ClaimId),'PORTAL',N'Hoàn tất chi trả mô phỏng',N'Hồ sơ đã hoàn tất thanh toán trong môi trường mô phỏng. Không phát sinh chuyển tiền thực tế.');
  COMMIT;
  SELECT * FROM ins.PaymentAttempt WHERE PaymentAttemptId=@AttemptId;
 END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK; THROW; END CATCH
END;
GO
