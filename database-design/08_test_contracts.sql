-- Read-only tests for 07_seed_contracts.sql. No dependency on SQL workflow procedures.
SET NOCOUNT ON;
IF (SELECT COUNT(*) FROM ins.Policy WHERE PolicyNumber IN ('HD-DEMO-001','HD-DEMO-002','HD-DEMO-003','HD-DEMO-004','HD-DEMO-005','HD-DEMO-006','HD-DEMO-007','HD-DEMO-008'))<>8
 THROW 51800,'Expected eight fixture policies.',1;
IF (SELECT COUNT(*) FROM ins.PolicyMember m JOIN ins.Policy p ON p.PolicyId=m.PolicyId
 WHERE p.PolicyNumber IN ('HD-DEMO-001','HD-DEMO-002','HD-DEMO-003','HD-DEMO-004','HD-DEMO-005','HD-DEMO-006','HD-DEMO-007','HD-DEMO-008'))<>10
 THROW 51801,'Expected ten fixture members.',1;
IF (SELECT COUNT(*) FROM ins.AppUser WHERE Username IN ('demo.customer.a','demo.customer.b') AND RoleCode='CUSTOMER')<>2
 THROW 51802,'Expected two customer identities.',1;
IF (SELECT COUNT(*) FROM ins.Person WHERE IdentityNumber IN ('DEMO-ID-A001','DEMO-ID-A002','DEMO-ID-A003','DEMO-ID-B001'))<>4
 THROW 51803,'Expected four fictional people.',1;
IF (SELECT COUNT(*) FROM ins.PolicyMember m JOIN ins.Policy p ON p.PolicyId=m.PolicyId WHERE p.PolicyNumber='HD-DEMO-001')<>3
 THROW 51804,'Family policy must contain three members.',1;

DECLARE @EventDate date='20261015';
DECLARE @Cases TABLE(PolicyNumber varchar(50),ExpectedStatus varchar(20),ExpectedInPeriod bit,ExpectedCommonPass bit,ExpectedSpecialPass bit);
INSERT @Cases VALUES
 ('HD-DEMO-001','ACTIVE',1,1,0),('HD-DEMO-002','ACTIVE',1,1,1),
 ('HD-DEMO-003','ACTIVE',1,0,0),('HD-DEMO-004','ACTIVE',1,1,0),
 ('HD-DEMO-005','EXPIRED',0,1,1),('HD-DEMO-006','SUSPENDED',1,1,0),
 ('HD-DEMO-007','ACTIVE',1,1,1),('HD-DEMO-008','ACTIVE',1,1,0);
IF EXISTS(SELECT 1 FROM @Cases x JOIN ins.Policy p ON p.PolicyNumber=x.PolicyNumber
 LEFT JOIN ins.PolicyStatusPeriod s ON s.PolicyId=p.PolicyId AND @EventDate>=s.ValidFrom AND (s.ValidTo IS NULL OR @EventDate<=s.ValidTo)
 CROSS JOIN ins.RuleSet r WHERE r.VersionCode='PDF_DEMO_ICD10_V2' AND
 (s.StatusCode IS NULL OR s.StatusCode<>x.ExpectedStatus
 OR x.ExpectedInPeriod<>CASE WHEN @EventDate BETWEEN p.EffectiveDate AND p.ExpiryDate THEN 1 ELSE 0 END
 OR x.ExpectedCommonPass<>CASE WHEN @EventDate>=DATEADD(day,r.CommonWaitingDays,p.EffectiveDate) THEN 1 ELSE 0 END
 OR x.ExpectedSpecialPass<>CASE WHEN @EventDate>=DATEADD(day,r.SpecialWaitingDays,p.EffectiveDate) THEN 1 ELSE 0 END))
 THROW 51805,'Event-date, status, or waiting-period scenario failed.',1;
IF (SELECT COUNT(*) FROM ins.HealthDeclaration h JOIN ins.PolicyMember m ON m.PolicyMemberId=h.PolicyMemberId JOIN ins.Policy p ON p.PolicyId=m.PolicyId
 WHERE p.PolicyNumber='HD-DEMO-002' AND h.SourceReference='SEED:CONTRACTS:V1' AND h.DiseaseCode IN ('I10','E11.9'))<>2
 THROW 51806,'Declared medical history fixture missing or duplicated.',1;
IF EXISTS(SELECT 1 FROM ins.HealthDeclaration h JOIN ins.PolicyMember m ON m.PolicyMemberId=h.PolicyMemberId JOIN ins.Policy p ON p.PolicyId=m.PolicyId
 WHERE p.PolicyNumber='HD-DEMO-007' AND h.SourceReference='SEED:CONTRACTS:V1')
 THROW 51807,'The no-declaration scenario was not preserved.',1;
IF (SELECT COUNT(*) FROM ins.Policy p JOIN ins.AppUser u ON u.UserId=p.OwnerUserId WHERE u.Username='demo.customer.a' AND p.PolicyNumber LIKE 'HD-DEMO-00[1-8]')<>7
 THROW 51808,'Customer A policy ownership scenario failed.',1;
IF NOT EXISTS(SELECT 1 FROM ins.Policy p JOIN ins.AppUser u ON u.UserId=p.OwnerUserId WHERE p.PolicyNumber='HD-DEMO-008' AND u.Username='demo.customer.b')
 THROW 51809,'Customer B policy ownership scenario failed.',1;
IF EXISTS(SELECT 1 FROM ins.PolicyStatusPeriod a JOIN ins.PolicyStatusPeriod b ON a.PolicyId=b.PolicyId AND a.PolicyStatusPeriodId<b.PolicyStatusPeriodId
 JOIN ins.Policy p ON p.PolicyId=a.PolicyId WHERE p.PolicyNumber LIKE 'HD-DEMO-00[1-8]'
 AND a.ValidFrom<=ISNULL(b.ValidTo,CONVERT(date,'99991231')) AND b.ValidFrom<=ISNULL(a.ValidTo,CONVERT(date,'99991231')))
 THROW 51810,'Fixture status periods overlap.',1;
PRINT 'PASS: 11 contract-fixture checks, including 8 event-date/status/waiting scenarios.';
GO
