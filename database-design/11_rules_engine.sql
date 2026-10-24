SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('ins.MockTaxInvoice') IS NULL
CREATE TABLE ins.MockTaxInvoice(
 SellerTaxCode varchar(30) NOT NULL, TemplateNumber varchar(40) NOT NULL,
 Series varchar(40) NOT NULL, InvoiceNumber varchar(60) NOT NULL,
 StatusCode varchar(20) NOT NULL CHECK(StatusCode IN('VALID','CANCELLED','REPLACED','NOT_FOUND','ERROR')),
 Description nvarchar(500) NOT NULL,
 PRIMARY KEY(SellerTaxCode,TemplateNumber,Series,InvoiceNumber)
);
IF NOT EXISTS(SELECT 1 FROM ins.RuleSet WHERE VersionCode='DEMO_RULES_V3') BEGIN
 DECLARE @old int=(SELECT TOP(1) RuleSetId FROM ins.RuleSet WHERE VersionCode='PDF_DEMO_ICD10_V2'),@new int;
 IF @old IS NULL THROW 52300,'ICD10 V2 ruleset required',1;
 INSERT ins.RuleSet(VersionCode,Description,CommonWaitingDays,SpecialWaitingDays,OcrReviewThreshold,IsPublished)
 SELECT 'DEMO_RULES_V3',N'Quy tắc demo: trùng hóa đơn đã chi trả đưa vào diện từ chối; trùng hồ sơ đang xử lý cảnh báo; API thuế mô phỏng; không phân luồng theo điểm OCR.',CommonWaitingDays,SpecialWaitingDays,NULL,1 FROM ins.RuleSet WHERE RuleSetId=@old;
 SET @new=SCOPE_IDENTITY();
 INSERT ins.RuleDisease SELECT @new,DiseaseCode,WaitingClass,IsExcluded,ExclusionReason FROM ins.RuleDisease WHERE RuleSetId=@old;
 INSERT ins.DocumentRequirement SELECT @new,TreatmentType,DocumentTypeCode,MinimumCount FROM ins.DocumentRequirement WHERE RuleSetId=@old;
 INSERT ins.RuleDefinition SELECT @new,RuleCode,SourceRule,RuleName,FailureCode,FailureRoute,Priority,CustomerMessage FROM ins.RuleDefinition WHERE RuleSetId=@old;
 UPDATE ins.RuleDefinition SET RuleName=N'Trùng hóa đơn với hồ sơ đã chi trả',CustomerMessage=N'Hóa đơn đã được chi trả trong một hồ sơ khác.' WHERE RuleSetId=@new AND RuleCode='R4_1';
 INSERT ins.RuleDefinition VALUES(@new,'R4_1_OPEN','4.1',N'Trùng hóa đơn với hồ sơ đang xử lý','REVIEW_DUPLICATE_PENDING','MANUAL_REVIEW',3,N'Hóa đơn xuất hiện trong một hồ sơ khác đang xử lý; cần nhân viên đối chiếu.');
END;
INSERT ins.MockTaxInvoice(SellerTaxCode,TemplateNumber,Series,InvoiceNumber,StatusCode,Description)
SELECT 'MST-DEMO-001','DEMO-01','DEMO/26E',v.num,v.status,N'Dữ liệu giả lập phục vụ kiểm thử Rule 4.2, không xác minh với cơ quan thuế.'
FROM(VALUES('00010001','VALID'),('00010002','CANCELLED'),('00010003','REPLACED'),('00010004','NOT_FOUND'),('00010005','ERROR'))v(num,status)
WHERE NOT EXISTS(SELECT 1 FROM ins.MockTaxInvoice t WHERE t.SellerTaxCode='MST-DEMO-001' AND t.TemplateNumber='DEMO-01' AND t.Series='DEMO/26E' AND t.InvoiceNumber=v.num);
COMMIT;
