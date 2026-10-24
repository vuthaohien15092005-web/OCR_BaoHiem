-- Preserve historical evaluations; publish separate declaration and invoice date checks.
SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF NOT EXISTS(SELECT 1 FROM ins.RuleSet WHERE VersionCode='DEMO_RULES_V5_DATES') BEGIN
 DECLARE @old int=(SELECT RuleSetId FROM ins.RuleSet WHERE VersionCode='DEMO_RULES_V4_J02'),@new int;
 IF @old IS NULL THROW 52510,'Apply migration 12_rules_j02.sql first',1;
 INSERT ins.RuleSet(VersionCode,Description,CommonWaitingDays,SpecialWaitingDays,OcrReviewThreshold,IsPublished)
 SELECT 'DEMO_RULES_V5_DATES',N'Kế thừa V4; tách ngày khai báo khớp chứng từ và ngày hóa đơn không trước ngày khám/nhập viện thành hai kết quả độc lập.',CommonWaitingDays,SpecialWaitingDays,NULL,1 FROM ins.RuleSet WHERE RuleSetId=@old;
 SET @new=SCOPE_IDENTITY();
 INSERT ins.RuleDisease SELECT @new,DiseaseCode,WaitingClass,IsExcluded,ExclusionReason FROM ins.RuleDisease WHERE RuleSetId=@old;
 INSERT ins.DocumentRequirement SELECT @new,TreatmentType,DocumentTypeCode,MinimumCount FROM ins.DocumentRequirement WHERE RuleSetId=@old;
 INSERT ins.RuleDefinition SELECT @new,RuleCode,SourceRule,RuleName,FailureCode,FailureRoute,Priority,CustomerMessage FROM ins.RuleDefinition WHERE RuleSetId=@old;
 INSERT ins.RuleDefinition(RuleSetId,RuleCode,SourceRule,RuleName,FailureCode,FailureRoute,Priority,CustomerMessage)
 SELECT @new,'R4_3_EVENT_DATE',SourceRule,N'Ngày khai báo khớp ngày trên chứng từ y tế','REVIEW_EVENT_DATE',FailureRoute,Priority,N'Cần làm rõ ngày khám/nhập viện hoặc xuất viện khai báo so với chứng từ.' FROM ins.RuleDefinition WHERE RuleSetId=@old AND RuleCode='R4_3_DATE';
 UPDATE ins.RuleDefinition SET CustomerMessage=N'Cần làm rõ ngày hóa đơn trước ngày khám/nhập viện trên chứng từ.' WHERE RuleSetId=@new AND RuleCode='R4_3_DATE';
END;
COMMIT;
