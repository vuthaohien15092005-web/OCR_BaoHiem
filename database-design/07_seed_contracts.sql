-- FICTIONAL contract fixtures for matching demos. Run AFTER 01_schema.sql and NEW 02_seed.sql.
-- No dependency on 03_workflow.sql, 04_smoke_test_rollback.sql or 05_upgrade_icd10_catalog.sql.
-- Adds 4 people, 2 disabled customer accounts, 8 policies, 10 members, 2 health declarations.
-- Safe to rerun: does not duplicate fixtures or reset passwords, account status, or existing records.
-- Conflicting existing fixtures cause rollback rather than silent overwrite.
SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRY
 BEGIN TRANSACTION;
 DECLARE @LockResult int;
 EXEC @LockResult=sys.sp_getapplock @Resource='ClaimDesk:Seed:Contracts:V1',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;
 IF @LockResult<0 THROW 51700,'Could not acquire contract seed lock.',1;
 IF NOT EXISTS(SELECT 1 FROM ins.RuleSet WHERE VersionCode='PDF_DEMO_ICD10_V2')
  THROW 51701,'Run the new 02_seed.sql before adding contract fixtures.',1;
 IF NOT EXISTS(SELECT 1 FROM ins.DiseaseCode WHERE DiseaseCode='I10')
  OR NOT EXISTS(SELECT 1 FROM ins.DiseaseCode WHERE DiseaseCode='E11.9')
  THROW 51702,'Required ICD-10 catalogue codes are missing.',1;

 DECLARE @People TABLE(IdentityNumber varchar(30),FullName nvarchar(150),DateOfBirth date,Email nvarchar(254));
 INSERT @People VALUES
 ('DEMO-ID-A001',N'Nguyễn Văn An','19920315','demo.customer.a@example.test'),
 ('DEMO-ID-A002',N'Trần Thu Hà','19940520',NULL),
 ('DEMO-ID-A003',N'Nguyễn Gia Bảo','20180810',NULL),
 ('DEMO-ID-B001',N'Lê Ngọc Linh','19900912','demo.customer.b@example.test');
 IF EXISTS(SELECT 1 FROM ins.Person p JOIN @People x ON x.IdentityNumber=p.IdentityNumber GROUP BY p.IdentityNumber HAVING COUNT(*)>1)
  THROW 51703,'Duplicate fixture identity numbers already exist.',1;
 IF EXISTS(SELECT 1 FROM ins.Person p JOIN @People x ON x.IdentityNumber=p.IdentityNumber
   WHERE p.FullName<>x.FullName OR p.DateOfBirth IS NULL OR p.DateOfBirth<>x.DateOfBirth)
  THROW 51704,'An existing person conflicts with the contract fixtures.',1;
 INSERT ins.Person(FullName,DateOfBirth,IdentityNumber,Email)
 SELECT x.FullName,x.DateOfBirth,x.IdentityNumber,x.Email FROM @People x
 WHERE NOT EXISTS(SELECT 1 FROM ins.Person p WHERE p.IdentityNumber=x.IdentityNumber);

 DECLARE @Accounts TABLE(Username nvarchar(100),IdentityNumber varchar(30));
 INSERT @Accounts VALUES('demo.customer.a','DEMO-ID-A001'),('demo.customer.b','DEMO-ID-B001');
 IF EXISTS(SELECT 1 FROM @Accounts x JOIN ins.AppUser u ON u.Username=x.Username
  JOIN ins.Person p ON p.IdentityNumber=x.IdentityNumber WHERE u.PersonId<>p.PersonId OR u.RoleCode<>'CUSTOMER')
  THROW 51705,'An existing username belongs to a different person or role.',1;
 INSERT ins.AppUser(PersonId,Username,PasswordHash,RoleCode,IsEnabled)
 SELECT p.PersonId,x.Username,NULL,'CUSTOMER',0 FROM @Accounts x JOIN ins.Person p ON p.IdentityNumber=x.IdentityNumber
 WHERE NOT EXISTS(SELECT 1 FROM ins.AppUser u WHERE u.Username=x.Username);

 DECLARE @Policies TABLE(PolicyNumber varchar(50),Username nvarchar(100),EffectiveDate date,ExpiryDate date);
 INSERT @Policies VALUES
 ('HD-DEMO-001','demo.customer.a','20260101','20261231'),
 ('HD-DEMO-002','demo.customer.a','20250101','20271231'),
 ('HD-DEMO-003','demo.customer.a','20261001','20270930'),
 ('HD-DEMO-004','demo.customer.a','20260601','20270531'),
 ('HD-DEMO-005','demo.customer.a','20250101','20260930'),
 ('HD-DEMO-006','demo.customer.a','20260101','20261231'),
 ('HD-DEMO-007','demo.customer.a','20250101','20271231'),
 ('HD-DEMO-008','demo.customer.b','20260101','20261231');
 IF EXISTS(SELECT 1 FROM @Policies x JOIN ins.Policy p ON p.PolicyNumber=x.PolicyNumber
  JOIN ins.AppUser u ON u.Username=x.Username
  WHERE p.OwnerUserId<>u.UserId OR p.PolicyholderPersonId<>u.PersonId OR p.EffectiveDate<>x.EffectiveDate OR p.ExpiryDate<>x.ExpiryDate)
  THROW 51706,'An existing policy conflicts with the contract fixtures.',1;
 INSERT ins.Policy(PolicyNumber,OwnerUserId,PolicyholderPersonId,EffectiveDate,ExpiryDate)
 SELECT x.PolicyNumber,u.UserId,u.PersonId,x.EffectiveDate,x.ExpiryDate FROM @Policies x JOIN ins.AppUser u ON u.Username=x.Username
 WHERE NOT EXISTS(SELECT 1 FROM ins.Policy p WHERE p.PolicyNumber=x.PolicyNumber);

 DECLARE @Periods TABLE(PolicyNumber varchar(50),StatusCode varchar(20),ValidFrom date,ValidTo date);
 INSERT @Periods
 SELECT PolicyNumber,'ACTIVE',EffectiveDate,CASE WHEN PolicyNumber='HD-DEMO-006' THEN CONVERT(date,'20260930') ELSE ExpiryDate END FROM @Policies;
 INSERT @Periods VALUES('HD-DEMO-005','EXPIRED','20261001',NULL),('HD-DEMO-006','SUSPENDED','20261001','20261231');
 IF EXISTS(SELECT 1 FROM @Periods x JOIN ins.Policy p ON p.PolicyNumber=x.PolicyNumber
  JOIN ins.PolicyStatusPeriod s ON s.PolicyId=p.PolicyId AND s.ValidFrom=x.ValidFrom
  WHERE s.StatusCode<>x.StatusCode OR ISNULL(s.ValidTo,CONVERT(date,'99991231'))<>ISNULL(x.ValidTo,CONVERT(date,'99991231')))
  THROW 51707,'An existing policy status period conflicts with the fixtures.',1;
 -- Do not insert a new period that overlaps a period already maintained by the user.
 IF EXISTS(SELECT 1 FROM @Periods x JOIN ins.Policy p ON p.PolicyNumber=x.PolicyNumber
  JOIN ins.PolicyStatusPeriod s ON s.PolicyId=p.PolicyId AND s.ValidFrom<>x.ValidFrom
  WHERE s.ValidFrom<=ISNULL(x.ValidTo,CONVERT(date,'99991231')) AND x.ValidFrom<=ISNULL(s.ValidTo,CONVERT(date,'99991231')))
  THROW 51708,'An existing policy status period would overlap a fixture period.',1;
 INSERT ins.PolicyStatusPeriod(PolicyId,StatusCode,ValidFrom,ValidTo,Reason)
 SELECT p.PolicyId,x.StatusCode,x.ValidFrom,x.ValidTo,N'Dữ liệu hợp đồng giả lập phục vụ đối chiếu, không phải hợp đồng thật.'
 FROM @Periods x JOIN ins.Policy p ON p.PolicyNumber=x.PolicyNumber
 WHERE NOT EXISTS(SELECT 1 FROM ins.PolicyStatusPeriod s WHERE s.PolicyId=p.PolicyId AND s.ValidFrom=x.ValidFrom);

 DECLARE @Members TABLE(PolicyNumber varchar(50),MemberNumber varchar(50),IdentityNumber varchar(30),RelationshipCode varchar(20));
 INSERT @Members
 SELECT x.PolicyNumber,REPLACE(x.PolicyNumber,'HD-','MB-')+'-SELF',p.IdentityNumber,'SELF'
 FROM @Policies x JOIN ins.AppUser u ON u.Username=x.Username JOIN ins.Person p ON p.PersonId=u.PersonId;
 INSERT @Members VALUES
 ('HD-DEMO-001','MB-DEMO-001-SPOUSE','DEMO-ID-A002','SPOUSE'),
 ('HD-DEMO-001','MB-DEMO-001-CHILD','DEMO-ID-A003','CHILD');
 IF EXISTS(SELECT 1 FROM @Members x JOIN ins.Policy p ON p.PolicyNumber=x.PolicyNumber
  JOIN ins.Person pe ON pe.IdentityNumber=x.IdentityNumber
  JOIN ins.PolicyMember m ON m.PolicyId=p.PolicyId AND m.MemberNumber=x.MemberNumber
  WHERE m.PersonId<>pe.PersonId OR m.RelationshipCode<>x.RelationshipCode OR m.CoverageStart<>p.EffectiveDate OR m.CoverageEnd<>p.ExpiryDate)
  THROW 51709,'An existing insured member conflicts with the fixtures.',1;
 INSERT ins.PolicyMember(PolicyId,PersonId,MemberNumber,RelationshipCode,CoverageStart,CoverageEnd)
 SELECT p.PolicyId,pe.PersonId,x.MemberNumber,x.RelationshipCode,p.EffectiveDate,p.ExpiryDate
 FROM @Members x JOIN ins.Policy p ON p.PolicyNumber=x.PolicyNumber JOIN ins.Person pe ON pe.IdentityNumber=x.IdentityNumber
 WHERE NOT EXISTS(SELECT 1 FROM ins.PolicyMember m WHERE m.PolicyId=p.PolicyId AND m.MemberNumber=x.MemberNumber);

 -- Known declared history for policy 002; policy 007 deliberately has no history fixture.
 -- Absence of a row is not proof of fraud or proof of disease onset before coverage.
 INSERT ins.HealthDeclaration(PolicyMemberId,DiseaseCode,DeclarationText,DeclaredOn,SourceReference)
 SELECT m.PolicyMemberId,x.Code,x.Description,'20250101','SEED:CONTRACTS:V1'
 FROM ins.PolicyMember m JOIN ins.Policy p ON p.PolicyId=m.PolicyId
 CROSS JOIN (VALUES ('I10',N'Đã khai báo tăng huyết áp trong tờ khai y tế giả lập.'),
                    ('E11.9',N'Đã khai báo đái tháo đường típ 2 trong tờ khai y tế giả lập.')) x(Code,Description)
 WHERE p.PolicyNumber='HD-DEMO-002' AND m.MemberNumber='MB-DEMO-002-SELF'
 AND NOT EXISTS(SELECT 1 FROM ins.HealthDeclaration h WHERE h.PolicyMemberId=m.PolicyMemberId AND h.DiseaseCode=x.Code AND h.DeclaredOn='20250101' AND h.SourceReference='SEED:CONTRACTS:V1');
 COMMIT;
 PRINT 'PASS: fictional contract fixtures saved. Re-running this file does not duplicate or reset existing fixtures.';
 PRINT 'Reference medical event date for scenarios: 2026-10-15. Accounts remain disabled until backend authentication is configured.';
END TRY
BEGIN CATCH
 IF @@TRANCOUNT>0 ROLLBACK;
 THROW;
END CATCH;
GO

-- Read-only matching preview at the documented event date. Does not create or adjudicate claims.
DECLARE @MedicalDate date='20261015';
SELECT u.Username,p.PolicyNumber,m.MemberNumber,pe.FullName,pe.IdentityNumber,m.RelationshipCode,
 p.EffectiveDate,p.ExpiryDate,s.StatusCode AS StatusAtMedicalDate,
 DATEADD(day,r.CommonWaitingDays,p.EffectiveDate) AS CommonWaitingEnds,
 DATEADD(day,r.SpecialWaitingDays,p.EffectiveDate) AS SpecialWaitingEnds
FROM ins.Policy p JOIN ins.AppUser u ON u.UserId=p.OwnerUserId
JOIN ins.PolicyMember m ON m.PolicyId=p.PolicyId JOIN ins.Person pe ON pe.PersonId=m.PersonId
LEFT JOIN ins.PolicyStatusPeriod s ON s.PolicyId=p.PolicyId AND @MedicalDate>=s.ValidFrom AND (s.ValidTo IS NULL OR @MedicalDate<=s.ValidTo)
CROSS JOIN ins.RuleSet r
WHERE p.PolicyNumber IN ('HD-DEMO-001','HD-DEMO-002','HD-DEMO-003','HD-DEMO-004','HD-DEMO-005','HD-DEMO-006','HD-DEMO-007','HD-DEMO-008')
 AND r.VersionCode='PDF_DEMO_ICD10_V2'
ORDER BY p.PolicyNumber,m.MemberNumber;
GO
