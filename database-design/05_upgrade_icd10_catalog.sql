-- UPGRADE ONLY: for a database where the ORIGINAL seed PDF_DEMO_V1 was already run.
-- Does not delete legacy DEMO_* rows, edit historical evaluations, or apply new rules to old claims.
-- Creates a new immutable insurance configuration PDF_DEMO_ICD10_V2 with six real ICD-10 codes.
-- Fresh installations: use 02_seed.sql; no need to run this file.
SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRY
 BEGIN TRANSACTION;
 DECLARE @LockResult int;
 EXEC @LockResult=sys.sp_getapplock @Resource='ClaimDesk:Upgrade:ICD10_V2',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;
 IF @LockResult<0 THROW 51500,'Could not acquire migration lock.',1;
 DECLARE @OldSet int,@NewSet int;
 SELECT @NewSet=RuleSetId FROM ins.RuleSet WHERE VersionCode='PDF_DEMO_ICD10_V2';
 IF @NewSet IS NOT NULL
 BEGIN
  IF (SELECT COUNT(*) FROM ins.RuleDisease WHERE RuleSetId=@NewSet)<>6
     OR EXISTS(SELECT 1 FROM (VALUES ('J00','COMMON',0),('J02.9','COMMON',0),('J06.9','COMMON',0),
       ('I10','SPECIAL',0),('E11.9','SPECIAL',0),('Z41.1','COMMON',1)) x(Code,WaitingClass,IsExcluded)
       WHERE NOT EXISTS(SELECT 1 FROM ins.RuleDisease r JOIN ins.DiseaseCode d ON d.DiseaseCode=r.DiseaseCode
          WHERE r.RuleSetId=@NewSet AND r.DiseaseCode=x.Code AND r.WaitingClass=x.WaitingClass AND r.IsExcluded=x.IsExcluded AND d.IsDemo=0))
    THROW 51501,'Existing ICD10_V2 configuration differs. Review manually; no overwrite performed.',1;
  COMMIT;
  PRINT 'PDF_DEMO_ICD10_V2 already exists and its six mappings are valid. No changes.';
  RETURN;
 END;
 SELECT @OldSet=RuleSetId FROM ins.RuleSet WHERE VersionCode='PDF_DEMO_V1';
 IF @OldSet IS NULL THROW 51502,'Legacy PDF_DEMO_V1 was not found. Use fresh seed for a new database.',1;

 INSERT ins.DiseaseCode(DiseaseCode,DiseaseName,IsChronic,IsDemo)
 SELECT x.Code,x.Name,x.IsChronic,0
 FROM (VALUES
 ('J00',N'Viêm mũi họng cấp (cảm lạnh)',0),
 ('J02.9',N'Viêm họng cấp, không xác định',0),
 ('J06.9',N'Nhiễm trùng đường hô hấp trên cấp, không xác định',0),
 ('I10',N'Tăng huyết áp nguyên phát',1),
 ('E11.9',N'Đái tháo đường típ 2 không có biến chứng',1),
 ('Z41.1',N'Phẫu thuật tạo hình khác vì lý do ngoại hình thẩm mỹ',0)
 ) x(Code,Name,IsChronic)
 WHERE NOT EXISTS(SELECT 1 FROM ins.DiseaseCode d WHERE d.DiseaseCode=x.Code);
 IF EXISTS(SELECT 1 FROM ins.DiseaseCode WHERE DiseaseCode IN ('J00','J02.9','J06.9','I10','E11.9','Z41.1') AND IsDemo<>0)
    THROW 51503,'An existing ICD code is marked synthetic. Review it manually; no metadata overwritten.',1;

 INSERT ins.RuleSet(VersionCode,Description,CommonWaitingDays,SpecialWaitingDays,OcrReviewThreshold,IsPublished)
 SELECT 'PDF_DEMO_ICD10_V2',N'ICD-10 giới hạn; phân nhóm và loại trừ bảo hiểm chỉ là cấu hình mô phỏng của đồ án.',
  CommonWaitingDays,SpecialWaitingDays,OcrReviewThreshold,IsPublished FROM ins.RuleSet WHERE RuleSetId=@OldSet;
 SET @NewSet=CONVERT(int,SCOPE_IDENTITY());
 INSERT ins.RuleDefinition(RuleSetId,RuleCode,SourceRule,RuleName,FailureCode,FailureRoute,Priority,CustomerMessage)
 SELECT @NewSet,RuleCode,SourceRule,RuleName,FailureCode,FailureRoute,Priority,CustomerMessage FROM ins.RuleDefinition WHERE RuleSetId=@OldSet;
 INSERT ins.DocumentRequirement(RuleSetId,TreatmentType,DocumentTypeCode,MinimumCount)
 SELECT @NewSet,TreatmentType,DocumentTypeCode,MinimumCount FROM ins.DocumentRequirement WHERE RuleSetId=@OldSet;
 INSERT ins.RuleDisease(RuleSetId,DiseaseCode,WaitingClass,IsExcluded,ExclusionReason) VALUES
 (@NewSet,'J00','COMMON',0,NULL),(@NewSet,'J02.9','COMMON',0,NULL),(@NewSet,'J06.9','COMMON',0,NULL),
 (@NewSet,'I10','SPECIAL',0,NULL),(@NewSet,'E11.9','SPECIAL',0,NULL),
 (@NewSet,'Z41.1','COMMON',1,N'Loại trừ dịch vụ thẩm mỹ trong cấu hình bảo hiểm mô phỏng của đồ án; không phải chính sách bảo hiểm thực tế.');
 COMMIT;
 PRINT 'Created PDF_DEMO_ICD10_V2. Legacy rules, codes, declarations and evaluations were preserved.';
END TRY
BEGIN CATCH
 IF @@TRANCOUNT>0 ROLLBACK;
 THROW;
END CATCH;
GO
