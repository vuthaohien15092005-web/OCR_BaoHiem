-- Optional smoke test. Runs inside a transaction and rolls back ALL test records.
-- Run only AFTER 01,02,03 in a development/test database. No real customer data.
SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRY
BEGIN TRANSACTION;
DECLARE @Person bigint,@Customer bigint,@Staff bigint,@Policy bigint,@Member bigint,@RuleSet int;
SELECT @RuleSet=RuleSetId FROM ins.RuleSet WHERE VersionCode='PDF_DEMO_ICD10_V2';
IF @RuleSet IS NULL THROW 52000,'Seed PDF_DEMO_ICD10_V2 is required.',1;
INSERT ins.Person(FullName) VALUES(N'Khách hàng kiểm thử'); SET @Person=SCOPE_IDENTITY();
INSERT ins.AppUser(PersonId,Username,RoleCode,IsEnabled) VALUES(@Person,CONCAT('test-customer-',NEWID()),'CUSTOMER',1); SET @Customer=SCOPE_IDENTITY();
INSERT ins.Person(FullName) VALUES(N'Nhân viên kiểm thử'); SET @Person=SCOPE_IDENTITY();
INSERT ins.AppUser(PersonId,Username,RoleCode,IsEnabled) VALUES(@Person,CONCAT('test-staff-',NEWID()),'STAFF',1); SET @Staff=SCOPE_IDENTITY();
SELECT @Person=PersonId FROM ins.AppUser WHERE UserId=@Customer;
INSERT ins.Policy(PolicyNumber,OwnerUserId,PolicyholderPersonId,EffectiveDate,ExpiryDate)
VALUES(CONCAT('TEST-',NEWID()),@Customer,@Person,'20200101','20301231'); SET @Policy=SCOPE_IDENTITY();
INSERT ins.PolicyStatusPeriod(PolicyId,StatusCode,ValidFrom,ValidTo) VALUES(@Policy,'ACTIVE','20200101','20301231');
INSERT ins.PolicyMember(PolicyId,PersonId,MemberNumber,RelationshipCode,CoverageStart,CoverageEnd)
VALUES(@Policy,@Person,'TEST-MEMBER','SELF','20200101','20301231'); SET @Member=SCOPE_IDENTITY();

DECLARE @Cases TABLE(Scenario varchar(15), ClaimId bigint, EvaluationRunId bigint);
DECLARE @Scenario varchar(15),@Claim bigint,@Submission bigint,@Evaluation bigint;
DECLARE case_cursor CURSOR LOCAL FAST_FORWARD FOR SELECT Scenario FROM (VALUES('PENDING'),('REJECT'),('CLEAN'),('WARNING')) x(Scenario);
OPEN case_cursor; FETCH NEXT FROM case_cursor INTO @Scenario;
WHILE @@FETCH_STATUS=0
BEGIN
 INSERT ins.Claim(ClaimNumber,CustomerUserId,PolicyId,PolicyMemberId,WorkflowStatus,SubmittedAt)
  VALUES(CONCAT('TEST-',@Scenario,'-',NEWID()),@Customer,@Policy,@Member,'PROCESSING',SYSUTCDATETIME()); SET @Claim=SCOPE_IDENTITY();
 INSERT ins.ClaimSubmission(ClaimId,SubmissionNo,DataVersion,DeclaredPolicyNumber,DeclaredMemberNumber,DeclaredFullName,TreatmentType,VisitDate,
  HospitalName,Province,DiagnosisText,ClaimAmount,PayeeName,BankCode,BankName,BankAccountNumber,SubmittedBy)
 VALUES(@Claim,1,1,'TEST-POLICY','TEST-MEMBER',N'Khách hàng kiểm thử','OUTPATIENT','20261015',
  N'Cơ sở y tế giả lập',N'Hà Nội',N'Chẩn đoán giả lập',2500000,N'KHACH HANG KIEM THU','DEMO',N'Ngân hàng giả lập','0000000001',@Customer);
 SET @Submission=SCOPE_IDENTITY();
 INSERT ins.EvaluationRun(ClaimId,SubmissionId,DataVersion,RuleSetId,InputSnapshotJson) VALUES(@Claim,@Submission,1,@RuleSet,N'{"mode":"TEST"}');
 SET @Evaluation=SCOPE_IDENTITY();
 INSERT ins.EvaluationResult(EvaluationRunId,RuleSetId,RuleCode,Outcome)
 SELECT @Evaluation,@RuleSet,RuleCode,CASE WHEN RuleCode='R2_2' THEN 'NOT_APPLICABLE' ELSE 'PASS' END FROM ins.RuleDefinition WHERE RuleSetId=@RuleSet;
 IF @Scenario='PENDING'
  UPDATE ins.EvaluationResult SET Outcome='FAIL' WHERE EvaluationRunId=@Evaluation AND RuleCode IN ('R4_0','R1_1');
 IF @Scenario='REJECT'
  UPDATE ins.EvaluationResult SET Outcome='FAIL' WHERE EvaluationRunId=@Evaluation AND RuleCode IN ('R1_1','R4_3_AMOUNT');
 IF @Scenario='WARNING'
  UPDATE ins.EvaluationResult SET Outcome='UNKNOWN' WHERE EvaluationRunId=@Evaluation AND RuleCode='R4_2';
 EXEC ins.usp_ApplyRouting @Evaluation;
 INSERT @Cases VALUES(@Scenario,@Claim,@Evaluation);
 FETCH NEXT FROM case_cursor INTO @Scenario;
END;
CLOSE case_cursor; DEALLOCATE case_cursor;

IF EXISTS(SELECT 1 FROM @Cases t JOIN ins.Claim c ON c.ClaimId=t.ClaimId WHERE
 (t.Scenario='PENDING' AND c.WorkflowStatus<>'PENDING_INFO') OR
 (t.Scenario='REJECT' AND c.WorkflowStatus<>'AUTO_REJECTED') OR
 (t.Scenario IN ('CLEAN','WARNING') AND c.WorkflowStatus<>'MANUAL_REVIEW'))
 THROW 52001,'Priority routing failed.',1;
IF (SELECT COUNT(*) FROM ins.EvaluationResult r JOIN @Cases c ON c.EvaluationRunId=r.EvaluationRunId WHERE c.Scenario='PENDING' AND r.Outcome='FAIL')<>2
 THROW 52002,'Multiple issues were not preserved.',1;
IF EXISTS(SELECT 1 FROM ins.NotificationOutbox n JOIN @Cases c ON c.ClaimId=n.ClaimId)
 THROW 52003,'Routing must not send final notifications.',1;
IF EXISTS(SELECT 1 FROM ins.vw_CustomerClaim v JOIN @Cases c ON c.ClaimId=v.ClaimId WHERE v.CustomerStatus<>'PROCESSING')
 THROW 52004,'Internal queue leaked into customer status.',1;

SELECT @Claim=ClaimId,@Evaluation=EvaluationRunId FROM @Cases WHERE Scenario='PENDING';
EXEC ins.usp_StaffAction @Claim,@Evaluation,@Staff,'REQUEST_INFO',N'Kiểm tra thiếu đơn thuốc',N'Vui lòng bổ sung đơn thuốc',
 N'[{"documentTypeCode":"PRESCRIPTION","issueCode":"PENDING_MISSING_DOCS","instruction":"Gửi đủ trang đơn thuốc"}]';
IF NOT EXISTS(SELECT 1 FROM ins.vw_CustomerClaim WHERE ClaimId=@Claim AND CustomerStatus='NEEDS_INFO')
 THROW 52005,'Supplement was not exposed after staff confirmation.',1;
IF NOT EXISTS(SELECT 1 FROM ins.SupplementRequest sr JOIN ins.SupplementItem si ON si.SupplementRequestId=sr.SupplementRequestId WHERE sr.ClaimId=@Claim)
 THROW 52006,'Supplement checklist was not saved.',1;

SELECT @Claim=ClaimId,@Evaluation=EvaluationRunId FROM @Cases WHERE Scenario='REJECT';
EXEC ins.usp_StaffAction @Claim,@Evaluation,@Staff,'EXCEPTION_REVIEW',N'Có giải trình cần thẩm định';
IF NOT EXISTS(SELECT 1 FROM ins.Claim WHERE ClaimId=@Claim AND WorkflowStatus='MANUAL_REVIEW') THROW 52007,'Exception transition failed.',1;
EXEC ins.usp_StaffAction @Claim,@Evaluation,@Staff,'REJECT_MANUAL',N'Đã xác minh vi phạm',N'Hồ sơ không đáp ứng điều kiện mô phỏng';
IF NOT EXISTS(SELECT 1 FROM ins.vw_CustomerClaim WHERE ClaimId=@Claim AND CustomerStatus='REJECTED') THROW 52008,'Final rejection failed.',1;

SELECT @Claim=ClaimId,@Evaluation=EvaluationRunId FROM @Cases WHERE Scenario='CLEAN';
EXEC ins.usp_StaffAction @Claim,@Evaluation,@Staff,'APPROVE_CONDITIONS',N'Đã kiểm tra hồ sơ';
IF EXISTS(SELECT 1 FROM ins.Settlement WHERE ClaimId=@Claim) THROW 52009,'Condition approval must not enter money.',1;
IF NOT EXISTS(SELECT 1 FROM ins.Claim WHERE ClaimId=@Claim AND SettlementStage='WAITING_AMOUNT_ENTRY') THROW 52010,'Settlement queue failed.',1;
EXEC ins.usp_SaveSettlement @Claim,@Staff,2500000,N'Xác định tiền tại Tab 4';
EXEC ins.usp_SaveSettlement @Claim,@Staff,2400000,N'Điều chỉnh sau kiểm tra bảng kê';
IF (SELECT COUNT(*) FROM ins.Settlement WHERE ClaimId=@Claim)<>2 THROW 52011,'Settlement history missing.',1;
IF (SELECT COUNT(*) FROM ins.Settlement WHERE ClaimId=@Claim AND IsCurrent=1)<>1 THROW 52012,'Multiple current settlements.',1;
DECLARE @FailedKey uniqueidentifier=NEWID(),@SuccessKey uniqueidentifier=NEWID();
EXEC ins.usp_ExecuteMockPayment @Claim,@Staff,@FailedKey,0;
IF EXISTS(SELECT 1 FROM ins.Claim WHERE ClaimId=@Claim AND WorkflowStatus='PAID') THROW 52013,'Failed payment marked paid.',1;
EXEC ins.usp_ExecuteMockPayment @Claim,@Staff,@SuccessKey,1;
EXEC ins.usp_ExecuteMockPayment @Claim,@Staff,@SuccessKey,1;
IF (SELECT COUNT(*) FROM ins.PaymentAttempt WHERE ClaimId=@Claim)<>2 THROW 52014,'Idempotency failed.',1;
IF (SELECT COUNT(*) FROM ins.PaymentAttempt WHERE ClaimId=@Claim AND StatusCode='SUCCEEDED')<>1 THROW 52015,'Duplicate payment success.',1;
IF (SELECT COUNT(*) FROM ins.NotificationOutbox WHERE ClaimId=@Claim AND EventKey=CONCAT('PAID:',@Claim))<>1 THROW 52016,'Duplicate completion notification.',1;
IF NOT EXISTS(SELECT 1 FROM ins.vw_CustomerClaim WHERE ClaimId=@Claim AND IsPaid=1) THROW 52017,'Customer paid status failed.',1;
IF (SELECT COUNT(*) FROM ins.vw_StaffQueue v JOIN @Cases c ON c.ClaimId=v.ClaimId)<>4 THROW 52018,'Staff queue view failed.',1;

ROLLBACK;
PRINT 'PASS: 19 assertions; routing, multiple issues, customer status, exceptions, supplement, approval, settlement history, failed payment, retry, idempotency. Test records rolled back.';
END TRY BEGIN CATCH
 IF CURSOR_STATUS('local','case_cursor')>=0 CLOSE case_cursor;
 IF CURSOR_STATUS('local','case_cursor')>-3 DEALLOCATE case_cursor;
 IF @@TRANCOUNT>0 ROLLBACK;
 THROW;
END CATCH;
GO
