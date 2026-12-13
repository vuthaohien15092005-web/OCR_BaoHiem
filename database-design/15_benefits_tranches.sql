SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF OBJECT_ID('ins.PolicyBenefit','U') IS NULL
 CREATE TABLE ins.PolicyBenefit (
  PolicyId bigint NOT NULL REFERENCES ins.Policy(PolicyId),
  TreatmentType varchar(15) NOT NULL CHECK (TreatmentType IN ('OUTPATIENT','INPATIENT')),
  CoPayPercent decimal(5,2) NOT NULL CHECK (CoPayPercent BETWEEN 0 AND 100),
  PerVisitLimit decimal(19,2) NOT NULL CHECK (PerVisitLimit >= 0),
  AnnualLimit decimal(19,2) NOT NULL CHECK (AnnualLimit >= 0),
  CONSTRAINT PK_PolicyBenefit PRIMARY KEY (PolicyId,TreatmentType)
 );

-- Giả định demo, số tiền tính theo VND. Giữ các quyền lợi đã được cấu hình khi chạy lại.
INSERT ins.PolicyBenefit(PolicyId,TreatmentType,CoPayPercent,PerVisitLimit,AnnualLimit)
 SELECT p.PolicyId,b.TreatmentType,b.CoPayPercent,b.PerVisitLimit,b.AnnualLimit
 FROM ins.Policy p CROSS JOIN (VALUES
  ('OUTPATIENT',20,1000000,20000000),('INPATIENT',0,50000000,100000000)
 ) b(TreatmentType,CoPayPercent,PerVisitLimit,AnnualLimit)
 WHERE p.PolicyNumber LIKE 'HD-DEMO-%' AND NOT EXISTS (
  SELECT 1 FROM ins.PolicyBenefit pb WHERE pb.PolicyId=p.PolicyId AND pb.TreatmentType=b.TreatmentType
 );

IF OBJECT_ID('ins.BenefitExclusionKeyword','U') IS NULL
 CREATE TABLE ins.BenefitExclusionKeyword (
  Keyword nvarchar(120) COLLATE Latin1_General_100_BIN2 NOT NULL PRIMARY KEY,
  Reason nvarchar(500) NOT NULL
 );

INSERT ins.BenefitExclusionKeyword(Keyword,Reason)
 SELECT k.Keyword,k.Reason FROM (VALUES
  (N'vitamin',N'Vitamin'),
  (N'thực phẩm chức năng',N'Thực phẩm chức năng'),
  (N'thuc pham chuc nang',N'Thực phẩm chức năng'),
  (N'mỹ phẩm',N'Mỹ phẩm'),(N'my pham',N'Mỹ phẩm'),
  (N'khẩu trang',N'Khẩu trang'),(N'dầu gội',N'Dầu gội'),
  (N'sữa',N'Sữa'),(N'bổ sung',N'Sản phẩm bổ sung'),(N'collagen',N'Collagen')
 ) k(Keyword,Reason)
 WHERE NOT EXISTS (SELECT 1 FROM ins.BenefitExclusionKeyword e WHERE e.Keyword=k.Keyword COLLATE Latin1_General_100_BIN2);

IF OBJECT_ID('ins.ClaimLineAssessment','U') IS NULL
 CREATE TABLE ins.ClaimLineAssessment (
  ClaimId bigint NOT NULL REFERENCES ins.Claim(ClaimId),
  DataVersion int NOT NULL CHECK (DataVersion > 0),
  [LineNo] int NOT NULL CHECK ([LineNo] > 0),
  SourceExtractedLineItemId bigint NULL REFERENCES ins.ExtractedLineItem(ExtractedLineItemId),
  Description nvarchar(1000) NULL,
  Quantity decimal(18,4) NULL,
  UnitPrice decimal(19,2) NULL,
  LineAmount decimal(19,2) NULL,
  SuggestedCategory varchar(10) NOT NULL CHECK (SuggestedCategory IN ('COVERED','EXCLUDED','UNCERTAIN')),
  Category varchar(10) NOT NULL CHECK (Category IN ('COVERED','EXCLUDED','UNCERTAIN')),
  Reason nvarchar(1000) NOT NULL,
  ConfirmedBy bigint NULL REFERENCES ins.AppUser(UserId),
  ConfirmedAt datetime2(3) NULL,
  CreatedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT PK_ClaimLineAssessment PRIMARY KEY (ClaimId,DataVersion,[LineNo])
 );

IF COL_LENGTH('ins.Settlement','TrancheNo') IS NULL
 ALTER TABLE ins.Settlement ADD TrancheNo tinyint NOT NULL CONSTRAINT DF_Settlement_TrancheNo DEFAULT (1)
  CONSTRAINT CK_Settlement_TrancheNo CHECK (TrancheNo BETWEEN 1 AND 2);

IF COL_LENGTH('ins.PaymentAttempt','TrancheNo') IS NULL
 ALTER TABLE ins.PaymentAttempt ADD TrancheNo tinyint NOT NULL CONSTRAINT DF_PaymentAttempt_TrancheNo DEFAULT (1)
  CONSTRAINT CK_PaymentAttempt_TrancheNo CHECK (TrancheNo BETWEEN 1 AND 2);

COMMIT;
GO
SET ANSI_NULLS ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET QUOTED_IDENTIFIER ON;
SET NUMERIC_ROUNDABORT OFF;
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF NOT EXISTS (SELECT 1 FROM sys.key_constraints WHERE parent_object_id=OBJECT_ID('ins.Settlement') AND name='UQ_Settlement_Claim_Tranche_Id')
 ALTER TABLE ins.Settlement ADD CONSTRAINT UQ_Settlement_Claim_Tranche_Id UNIQUE (ClaimId,TrancheNo,SettlementId);

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id=OBJECT_ID('ins.PaymentAttempt') AND name='FK_PaymentAttempt_Settlement_Tranche')
 ALTER TABLE ins.PaymentAttempt ADD CONSTRAINT FK_PaymentAttempt_Settlement_Tranche
  FOREIGN KEY (ClaimId,TrancheNo,SettlementId) REFERENCES ins.Settlement(ClaimId,TrancheNo,SettlementId);

IF NOT EXISTS (SELECT 1 FROM sys.indexes i JOIN sys.index_columns c ON c.object_id=i.object_id AND c.index_id=i.index_id
 WHERE i.object_id=OBJECT_ID('ins.Settlement') AND i.name='UX_Settlement_Current' AND c.key_ordinal=2
  AND COL_NAME(c.object_id,c.column_id)='TrancheNo')
BEGIN
 DROP INDEX IF EXISTS UX_Settlement_Current ON ins.Settlement;
 CREATE UNIQUE INDEX UX_Settlement_Current ON ins.Settlement(ClaimId,TrancheNo) WHERE IsCurrent=1;
END;

IF NOT EXISTS (SELECT 1 FROM sys.indexes i JOIN sys.index_columns c ON c.object_id=i.object_id AND c.index_id=i.index_id
 WHERE i.object_id=OBJECT_ID('ins.PaymentAttempt') AND i.name='UX_Payment_OneSuccess' AND c.key_ordinal=2
  AND COL_NAME(c.object_id,c.column_id)='TrancheNo')
BEGIN
 DROP INDEX IF EXISTS UX_Payment_OneSuccess ON ins.PaymentAttempt;
 CREATE UNIQUE INDEX UX_Payment_OneSuccess ON ins.PaymentAttempt(ClaimId,TrancheNo) WHERE StatusCode='SUCCEEDED';
END;
-- UX_Payment_OneProcessing vẫn theo ClaimId.
COMMIT;
GO
CREATE OR ALTER PROCEDURE ins.usp_SaveSettlement
 @ClaimId bigint,@ActorUserId bigint,@ApprovedAmount decimal(19,2),@CalculationNote nvarchar(2000),@TrancheNo tinyint=1
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON; SET ARITHABORT ON;
 BEGIN TRY
  BEGIN TRANSACTION;
  DECLARE @Status varchar(30),@Stage varchar(30),@Customer bigint,@DecisionId bigint,@Version int,@SubmissionId bigint,@SettlementId bigint;
  IF NOT EXISTS(SELECT 1 FROM ins.AppUser WHERE UserId=@ActorUserId AND IsEnabled=1 AND RoleCode IN ('STAFF','ASSESSOR','FINANCE','ADMIN'))
    THROW 51300,'An enabled settlement staff account is required.',1;
  IF @TrancheNo IS NULL OR @TrancheNo NOT IN (1,2) THROW 51305,'Invalid tranche.',1;
  SELECT @Status=WorkflowStatus,@Stage=SettlementStage,@Customer=CustomerUserId
   FROM ins.Claim WITH(UPDLOCK,HOLDLOCK) WHERE ClaimId=@ClaimId;
  IF @Status IS NULL OR @Status<>'PAYMENT_SETTLEMENT' OR @Stage NOT IN ('WAITING_AMOUNT_ENTRY','WAITING_PAYMENT_EXECUTION','PAYMENT_FAILED')
    THROW 51301,'Claim is not awaiting settlement.',1;
  IF @ApprovedAmount IS NULL OR @ApprovedAmount<0
   OR NULLIF(LTRIM(RTRIM(@CalculationNote)),N'') IS NULL
    THROW 51302,'A valid amount and calculation note are required.',1;
  IF EXISTS(SELECT 1 FROM ins.PaymentAttempt WHERE ClaimId=@ClaimId
   AND (StatusCode IN ('CREATED','PROCESSING','UNKNOWN') OR (TrancheNo=@TrancheNo AND StatusCode='SUCCEEDED')))
    THROW 51303,'Cannot change settlement with unresolved or successful payment for this tranche.',1;
  IF @TrancheNo=2 AND NOT EXISTS(SELECT 1 FROM ins.PaymentAttempt WHERE ClaimId=@ClaimId AND TrancheNo=1 AND StatusCode='SUCCEEDED')
    THROW 51306,'Tranche one must succeed before tranche two.',1;
  SELECT TOP(1) @DecisionId=StaffDecisionId FROM ins.StaffDecision WHERE ClaimId=@ClaimId AND ActionCode='APPROVE_CONDITIONS' ORDER BY StaffDecisionId DESC;
  IF @DecisionId IS NULL THROW 51304,'Condition approval is required.',1;

  UPDATE ins.Settlement SET IsCurrent=0 WHERE ClaimId=@ClaimId AND TrancheNo=@TrancheNo AND IsCurrent=1;
  IF @ApprovedAmount=0
  BEGIN
   UPDATE ins.Claim SET WorkflowStatus='PAID',SettlementStage='PAID_SUCCESS',UpdatedAt=SYSUTCDATETIME() WHERE ClaimId=@ClaimId;
   INSERT ins.ClaimEvent(ClaimId,ActorUserId,EventType,FromStatus,ToStatus,DetailsJson)
    VALUES(@ClaimId,@ActorUserId,'MOCK_PAYMENT_NO_BALANCE',@Status,'PAID',
     (SELECT @TrancheNo AS TrancheNo,@CalculationNote AS Reason FOR JSON PATH,WITHOUT_ARRAY_WRAPPER));
   INSERT ins.NotificationOutbox(ClaimId,RecipientUserId,EventKey,ChannelCode,Title,Body)
    VALUES(@ClaimId,@Customer,CONCAT('PAID:',@ClaimId),'PORTAL',N'Hoàn tất chi trả mô phỏng',
     CASE WHEN @TrancheNo=1 THEN N'Hồ sơ đã hoàn tất thẩm định chi trả. Số tiền chi trả là 0 đồng theo kết quả đối soát từng dòng và hạn mức quyền lợi.'
      ELSE N'Hồ sơ đã hoàn tất. Số tiền chi trả bổ sung là 0 đồng.' END);
   COMMIT;
   SELECT @SettlementId AS SettlementId;
   RETURN;
  END;

  SELECT @Version=ISNULL(MAX(VersionNo),0)+1 FROM ins.Settlement WHERE ClaimId=@ClaimId;
  SELECT TOP(1) @SubmissionId=SubmissionId FROM ins.ClaimSubmission WHERE ClaimId=@ClaimId ORDER BY SubmissionNo DESC;
  INSERT ins.Settlement(ClaimId,TrancheNo,ConditionDecisionId,VersionNo,ApprovedAmount,PayeeName,BankCode,BankName,BankAccountNumber,CalculationNote,EnteredBy)
   SELECT @ClaimId,@TrancheNo,@DecisionId,@Version,@ApprovedAmount,PayeeName,BankCode,BankName,BankAccountNumber,@CalculationNote,@ActorUserId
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
 @ClaimId bigint,@ActorUserId bigint,@IdempotencyKey uniqueidentifier,@SimulateSuccess bit=1,
 @TrancheNo tinyint=NULL,@CloseClaim bit=NULL
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON; SET ARITHABORT ON;
 BEGIN TRY
  BEGIN TRANSACTION;
  DECLARE @Status varchar(30),@Stage varchar(30),@Customer bigint,@SettlementId bigint,@AttemptId bigint,
   @ExistingClaimId bigint,@ExistingTrancheNo tinyint,@ToStatus varchar(30),@ToStage varchar(30);
  IF NOT EXISTS(SELECT 1 FROM ins.AppUser WHERE UserId=@ActorUserId AND IsEnabled=1 AND RoleCode IN ('STAFF','ASSESSOR','FINANCE','ADMIN'))
    THROW 51400,'An enabled payment staff account is required.',1;
  IF @IdempotencyKey IS NULL OR @SimulateSuccess IS NULL THROW 51401,'Idempotency key and mock result are required.',1;
  -- Omit the tranche for the legacy single-payment flow. Explicit tranche one is partial by default.
  SET @CloseClaim=COALESCE(@CloseClaim,CASE WHEN @TrancheNo IS NULL OR @TrancheNo=2 THEN 1 ELSE 0 END);
  SET @TrancheNo=ISNULL(@TrancheNo,1);
  IF @TrancheNo NOT IN (1,2) OR (@TrancheNo=2 AND @CloseClaim=0) THROW 51406,'Invalid tranche or closing option.',1;
  SELECT @Status=WorkflowStatus,@Stage=SettlementStage,@Customer=CustomerUserId
   FROM ins.Claim WITH(UPDLOCK,HOLDLOCK) WHERE ClaimId=@ClaimId;
  SELECT @AttemptId=PaymentAttemptId,@ExistingClaimId=ClaimId,@ExistingTrancheNo=TrancheNo
   FROM ins.PaymentAttempt WITH(UPDLOCK,HOLDLOCK) WHERE IdempotencyKey=@IdempotencyKey;
  IF @AttemptId IS NOT NULL
  BEGIN
   IF @ClaimId IS NULL OR @ExistingClaimId<>@ClaimId OR @ExistingTrancheNo<>@TrancheNo
    THROW 51402,'Idempotency key belongs to another claim or tranche.',1;
   COMMIT; SELECT * FROM ins.PaymentAttempt WHERE PaymentAttemptId=@AttemptId; RETURN;
  END;
  IF @Status IS NULL OR @Status<>'PAYMENT_SETTLEMENT' OR @Stage NOT IN ('WAITING_PAYMENT_EXECUTION','PAYMENT_FAILED')
    THROW 51403,'Claim is not ready for mock payment.',1;
  IF EXISTS(SELECT 1 FROM ins.PaymentAttempt WHERE ClaimId=@ClaimId
   AND (StatusCode IN ('CREATED','PROCESSING','UNKNOWN') OR (TrancheNo=@TrancheNo AND StatusCode='SUCCEEDED')))
    THROW 51404,'A payment is already successful for this tranche or unresolved.',1;
  IF @TrancheNo=2 AND NOT EXISTS(SELECT 1 FROM ins.PaymentAttempt WHERE ClaimId=@ClaimId AND TrancheNo=1 AND StatusCode='SUCCEEDED')
    THROW 51407,'Tranche one must succeed before tranche two.',1;
  SELECT @SettlementId=SettlementId FROM ins.Settlement WHERE ClaimId=@ClaimId AND TrancheNo=@TrancheNo AND IsCurrent=1;
  IF @SettlementId IS NULL THROW 51405,'Settlement amount is missing for this tranche.',1;
  INSERT ins.PaymentAttempt(ClaimId,TrancheNo,SettlementId,IdempotencyKey,StatusCode,InitiatedBy)
   VALUES(@ClaimId,@TrancheNo,@SettlementId,@IdempotencyKey,'PROCESSING',@ActorUserId);
  SET @AttemptId=CONVERT(bigint,SCOPE_IDENTITY());

  -- LOCAL MOCK ONLY. No HTTP or external payment provider.
  UPDATE ins.PaymentAttempt SET StatusCode=CASE WHEN @SimulateSuccess=1 THEN 'SUCCEEDED' ELSE 'FAILED' END,
   ProviderReference=CONCAT('MOCK-',@AttemptId),ResponseJson=CASE WHEN @SimulateSuccess=1 THEN N'{"mode":"MOCK","success":true}' ELSE N'{"mode":"MOCK","success":false}' END,
   CompletedAt=SYSUTCDATETIME() WHERE PaymentAttemptId=@AttemptId;
  SET @ToStatus='PAYMENT_SETTLEMENT';
  SET @ToStage='PAYMENT_FAILED';
  IF @SimulateSuccess=1
  BEGIN
   SET @ToStage='WAITING_AMOUNT_ENTRY';
   IF @CloseClaim=1
    SELECT @ToStatus='PAID',@ToStage='PAID_SUCCESS';
   ELSE IF EXISTS(SELECT 1 FROM ins.SupplementRequest WHERE ClaimId=@ClaimId AND StatusCode='OPEN')
    SELECT @ToStatus='PENDING_INFO',@ToStage=NULL;
  END;
  UPDATE ins.Claim SET WorkflowStatus=@ToStatus,SettlementStage=@ToStage,UpdatedAt=SYSUTCDATETIME() WHERE ClaimId=@ClaimId;
  INSERT ins.ClaimEvent(ClaimId,ActorUserId,EventType,FromStatus,ToStatus,ReferenceType,ReferenceId)
   VALUES(@ClaimId,@ActorUserId,CASE WHEN @SimulateSuccess=1 THEN 'MOCK_PAYMENT_SUCCEEDED' ELSE 'MOCK_PAYMENT_FAILED' END,
    @Status,@ToStatus,'PaymentAttempt',@AttemptId);
  IF @SimulateSuccess=1
   INSERT ins.NotificationOutbox(ClaimId,RecipientUserId,EventKey,ChannelCode,Title,Body)
    VALUES(@ClaimId,@Customer,CONCAT(CASE WHEN @CloseClaim=1 THEN 'PAID:' ELSE 'PAID_T1:' END,@ClaimId),'PORTAL',
     CASE WHEN @CloseClaim=1 THEN N'Hoàn tất chi trả mô phỏng' ELSE N'Đã chi trả mô phỏng đợt 1' END,
     CASE WHEN @CloseClaim=1 THEN N'Hồ sơ đã hoàn tất thanh toán trong môi trường mô phỏng. Không phát sinh chuyển tiền thực tế.'
      ELSE N'Hồ sơ đã được chi trả đợt 1 trong môi trường mô phỏng.' END);
  COMMIT;
  SELECT * FROM ins.PaymentAttempt WHERE PaymentAttemptId=@AttemptId;
 END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK; THROW; END CATCH
END;
GO
