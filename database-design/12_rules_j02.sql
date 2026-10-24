-- Add the category J02 as printed on the user's prescription; retain used rulesets.
SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF NOT EXISTS(SELECT 1 FROM ins.DiseaseCode WHERE DiseaseCode='J02')
 INSERT ins.DiseaseCode(DiseaseCode,DiseaseName,IsChronic,IsDemo)
 VALUES('J02',N'Viêm họng cấp - mã nhóm ghi trên đơn thuốc nguồn',0,0);
IF NOT EXISTS(SELECT 1 FROM ins.RuleSet WHERE VersionCode='DEMO_RULES_V4_J02') BEGIN
 DECLARE @old int=(SELECT RuleSetId FROM ins.RuleSet WHERE VersionCode='DEMO_RULES_V3'),@new int;
 IF @old IS NULL THROW 52500,'Apply migration 11_rules_engine.sql first',1;
 INSERT ins.RuleSet(VersionCode,Description,CommonWaitingDays,SpecialWaitingDays,OcrReviewThreshold,IsPublished)
 SELECT 'DEMO_RULES_V4_J02',N'Kế thừa V3; bổ sung mã nhóm J02 theo đơn thuốc nguồn, phân nhóm COMMON chỉ phục vụ demo. Không tự suy diễn J02 thành J02.9.',CommonWaitingDays,SpecialWaitingDays,NULL,1 FROM ins.RuleSet WHERE RuleSetId=@old;
 SET @new=SCOPE_IDENTITY();
 INSERT ins.RuleDisease SELECT @new,DiseaseCode,WaitingClass,IsExcluded,ExclusionReason FROM ins.RuleDisease WHERE RuleSetId=@old;
 INSERT ins.RuleDisease VALUES(@new,'J02','COMMON',0,NULL);
 INSERT ins.DocumentRequirement SELECT @new,TreatmentType,DocumentTypeCode,MinimumCount FROM ins.DocumentRequirement WHERE RuleSetId=@old;
 INSERT ins.RuleDefinition SELECT @new,RuleCode,SourceRule,RuleName,FailureCode,FailureRoute,Priority,CustomerMessage FROM ins.RuleDefinition WHERE RuleSetId=@old;
END;
COMMIT;
