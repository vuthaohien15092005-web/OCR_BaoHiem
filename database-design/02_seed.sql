-- Limited real ICD-10 catalogue; insurance grouping/waiting/exclusion are DEMO configuration only.
-- Code titles verified against NHS ICD-10 Fifth Edition. See Danh-muc-ICD10-demo.md.
-- No customer records or API credentials. Use 05_upgrade_icd10_catalog.sql for an existing v1 database.
SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF EXISTS (SELECT 1 FROM ins.RuleSet WHERE VersionCode IN ('PDF_DEMO_V1','PDF_DEMO_ICD10_V2'))
    THROW 51001, 'A demo ruleset already exists. Do not rerun seed; use the upgrade script for v1.', 1;

INSERT ins.RuleSet(VersionCode, Description, CommonWaitingDays, SpecialWaitingDays, OcrReviewThreshold, IsPublished)
VALUES ('PDF_DEMO_ICD10_V2', N'Bộ quy tắc bảo hiểm mô phỏng, dùng danh mục ICD-10 giới hạn. Phân nhóm và loại trừ chỉ phục vụ đồ án; chưa quy định ngưỡng OCR bằng số.', 30, 365, NULL, 1);
DECLARE @RuleSetId int = CONVERT(int, SCOPE_IDENTITY());

INSERT ins.DocumentType(DocumentTypeCode, DisplayName) VALUES
('INVOICE', N'Hóa đơn tài chính'), ('COST_STATEMENT', N'Bảng kê chi phí'),
('PRESCRIPTION', N'Đơn thuốc'), ('DISCHARGE_SUMMARY', N'Giấy ra viện');

INSERT ins.DocumentRequirement(RuleSetId, TreatmentType, DocumentTypeCode) VALUES
(@RuleSetId,'OUTPATIENT','INVOICE'), (@RuleSetId,'OUTPATIENT','COST_STATEMENT'), (@RuleSetId,'OUTPATIENT','PRESCRIPTION'),
(@RuleSetId,'INPATIENT','INVOICE'), (@RuleSetId,'INPATIENT','COST_STATEMENT'), (@RuleSetId,'INPATIENT','DISCHARGE_SUMMARY');

INSERT ins.DiseaseCode(DiseaseCode, DiseaseName, IsChronic, IsDemo) VALUES
('J00',N'Viêm mũi họng cấp (cảm lạnh)',0,0),
('J02.9',N'Viêm họng cấp, không xác định',0,0),
('J06.9',N'Nhiễm trùng đường hô hấp trên cấp, không xác định',0,0),
('I10',N'Tăng huyết áp nguyên phát',1,0),
('E11.9',N'Đái tháo đường típ 2 không có biến chứng',1,0),
('Z41.1',N'Phẫu thuật tạo hình khác vì lý do ngoại hình thẩm mỹ',0,0);
-- IsDemo=0 identifies a real ICD code. It does NOT make RuleDisease insurance policy real.
-- Z41.1 is a health-service encounter/reason code, not a diagnosis of disease.
INSERT ins.RuleDisease(RuleSetId,DiseaseCode,WaitingClass,IsExcluded,ExclusionReason) VALUES
(@RuleSetId,'J00','COMMON',0,NULL),
(@RuleSetId,'J02.9','COMMON',0,NULL),
(@RuleSetId,'J06.9','COMMON',0,NULL),
(@RuleSetId,'I10','SPECIAL',0,NULL),
(@RuleSetId,'E11.9','SPECIAL',0,NULL),
(@RuleSetId,'Z41.1','COMMON',1,N'Loại trừ dịch vụ thẩm mỹ trong cấu hình bảo hiểm mô phỏng của đồ án; không phải chính sách bảo hiểm thực tế.');

INSERT ins.RuleDefinition(RuleSetId,RuleCode,SourceRule,RuleName,FailureCode,FailureRoute,Priority,CustomerMessage) VALUES
(@RuleSetId,'R1_1','1.1',N'Trạng thái hợp đồng tại ngày sự kiện','ERR_POLICY_INACTIVE','AUTO_REJECTED',2,N'Hợp đồng không có hiệu lực tại thời điểm phát sinh sự kiện.'),
(@RuleSetId,'R1_2','1.2',N'Người được bảo hiểm thuộc hợp đồng','ERR_MEMBER_NOT_FOUND','AUTO_REJECTED',2,N'Người yêu cầu không có tên trong danh sách người được bảo hiểm của hợp đồng.'),
(@RuleSetId,'R1_3','1.3',N'Ngày sự kiện trong thời hạn bảo hiểm','ERR_DATE_OUT_OF_COVERAGE','AUTO_REJECTED',2,N'Ngày phát sinh sự kiện nằm ngoài thời hạn bảo hiểm.'),
(@RuleSetId,'R2_1','2.1',N'Thời gian chờ bệnh thông thường','ERR_WAITING_PERIOD_COMMON','AUTO_REJECTED',2,N'Sự kiện chưa đủ thời gian chờ bệnh thông thường theo hợp đồng mô phỏng.'),
(@RuleSetId,'R2_2','2.2',N'Thời gian chờ bệnh đặc biệt','ERR_WAITING_PERIOD_SPECIAL','AUTO_REJECTED',2,N'Sự kiện chưa đủ thời gian chờ bệnh đặc biệt theo hợp đồng mô phỏng.'),
(@RuleSetId,'R2_3','2.3',N'Danh mục loại trừ','ERR_EXCLUSION_ICD10','AUTO_REJECTED',2,N'Chẩn đoán thuộc danh mục loại trừ của hợp đồng mô phỏng.'),
(@RuleSetId,'R2_4','2.4',N'Cảnh báo bệnh có sẵn','REVIEW_PRE_EXISTING_DISEASE','MANUAL_REVIEW',3,N'Hồ sơ cần được kiểm tra thêm thông tin y tế.'),
(@RuleSetId,'R4_0','4.0',N'Đủ chứng từ bắt buộc','PENDING_MISSING_DOCS','PENDING_INFO',1,N'Vui lòng bổ sung đầy đủ chứng từ theo loại hình điều trị.'),
(@RuleSetId,'R4_1','4.1',N'Trùng mẫu số, ký hiệu, số hóa đơn, mã số thuế','ERR_DUPLICATE_INVOICE','AUTO_REJECTED',2,N'Hóa đơn xuất hiện trên một yêu cầu bồi thường khác.'),
(@RuleSetId,'R4_2','4.2',N'Đối soát hóa đơn qua Mock API thuế','REVIEW_GDT_INVALID','MANUAL_REVIEW',3,N'Hóa đơn cần được xác minh thêm.'),
(@RuleSetId,'R4_3_QUALITY','4.3',N'Chất lượng ảnh và khả năng đọc dữ liệu','PENDING_REUPLOAD_INVOICE','PENDING_INFO',1,N'Vui lòng gửi lại ảnh chứng từ đầy đủ, rõ nét.'),
(@RuleSetId,'R4_3_NAME','4.3',N'Nhất quán tên người được bảo hiểm','REVIEW_DATA_MISMATCH','MANUAL_REVIEW',3,N'Thông tin hồ sơ cần được đối chiếu thêm.'),
(@RuleSetId,'R4_3_AMOUNT','4.3',N'Tổng hóa đơn bằng tổng bảng kê, dung sai 0 đồng','REVIEW_DATA_MISMATCH','MANUAL_REVIEW',3,N'Số tiền trên các chứng từ cần được đối chiếu thêm.'),
(@RuleSetId,'R4_3_DATE','4.3',N'Ngày hóa đơn không trước ngày khám hoặc nhập viện','REVIEW_DATA_MISMATCH','MANUAL_REVIEW',3,N'Ngày trên các chứng từ cần được đối chiếu thêm.');
COMMIT;
GO
