SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF NOT EXISTS(SELECT 1 FROM ins.RuleSet WHERE VersionCode='DEMO_RULES_V6_DOCUMENTS') BEGIN
 DECLARE @old int=(SELECT RuleSetId FROM ins.RuleSet WHERE VersionCode='DEMO_RULES_V5_DATES'),@new int;
 IF @old IS NULL THROW 52520,'Apply migration 13_split_date_rules.sql first',1;
 INSERT ins.RuleSet(VersionCode,Description,CommonWaitingDays,SpecialWaitingDays,OcrReviewThreshold,IsPublished)
 SELECT 'DEMO_RULES_V6_DOCUMENTS',N'Kế thừa V5; kiểm tra đúng loại chứng từ và các trường OCR thiết yếu. Thiếu thông tin cần đối chiếu chuyển yêu cầu bổ sung. Không phân luồng theo điểm OCR.',CommonWaitingDays,SpecialWaitingDays,NULL,1 FROM ins.RuleSet WHERE RuleSetId=@old;
 SET @new=SCOPE_IDENTITY();
 INSERT ins.RuleDisease SELECT @new,DiseaseCode,WaitingClass,IsExcluded,ExclusionReason FROM ins.RuleDisease WHERE RuleSetId=@old;
 INSERT ins.DocumentRequirement SELECT @new,TreatmentType,DocumentTypeCode,MinimumCount FROM ins.DocumentRequirement WHERE RuleSetId=@old;
 INSERT ins.RuleDefinition SELECT @new,RuleCode,SourceRule,RuleName,FailureCode,FailureRoute,Priority,CustomerMessage FROM ins.RuleDefinition WHERE RuleSetId=@old;
 INSERT ins.RuleDefinition(RuleSetId,RuleCode,SourceRule,RuleName,FailureCode,FailureRoute,Priority,CustomerMessage) VALUES
 (@new,'R4_0_TYPE','4.0',N'Chứng từ đúng loại và không dùng trùng giữa các loại','INFO_DOCUMENT_TYPE','PENDING_INFO',1,N'Vui lòng tải đúng chứng từ cho từng mục.'),
 (@new,'R4_0_FIELDS','4.3',N'Đủ thông tin thiết yếu trên chứng từ','INFO_REQUIRED_FIELDS','PENDING_INFO',1,N'Vui lòng bổ sung chứng từ rõ và đầy đủ các thông tin còn thiếu.');
END;
COMMIT;
