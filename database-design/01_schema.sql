-- SQL Server 2019+ | ClaimDesk | 3 PDF specifications supplied by the user
-- Run in a NEW/EMPTY database selected in SSMS. No DROP, no ALTER of existing tables.
-- This script is transactional and intentionally stops if the schema already contains tables.
SET NOCOUNT ON;
SET XACT_ABORT ON;
GO
IF EXISTS (SELECT 1 FROM sys.tables WHERE schema_id=SCHEMA_ID('ins'))
    THROW 51000, 'Schema ins already contains tables. Use an empty database.', 1;
GO
BEGIN TRANSACTION;
IF SCHEMA_ID('ins') IS NULL EXEC(N'CREATE SCHEMA ins AUTHORIZATION dbo;');

-- Cá nhân: bên mua bảo hiểm hoặc người được bảo hiểm.
CREATE TABLE ins.Person (
PersonId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
FullName nvarchar(150) NOT NULL,
DateOfBirth date NULL,
IdentityNumber varchar(30) NULL,
Phone varchar(30) NULL,
Email nvarchar(254) NULL,
CreatedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()
);

-- Tài khoản và vai trò ứng dụng; mật khẩu chỉ lưu dạng băm.
CREATE TABLE ins.AppUser (
UserId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
PersonId bigint NOT NULL REFERENCES ins.Person(PersonId),
Username nvarchar(100) NOT NULL UNIQUE,
PasswordHash varchar(255) NULL,
RoleCode varchar(20) NOT NULL,
IsEnabled bit NOT NULL DEFAULT 0,
CreatedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
CHECK (RoleCode IN ('CUSTOMER','STAFF','ASSESSOR','FINANCE','ADMIN'))
);

-- Hợp đồng và chủ hợp đồng; trạng thái theo thời gian nằm ở PolicyStatusPeriod.
CREATE TABLE ins.Policy (
PolicyId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
PolicyNumber varchar(50) NOT NULL UNIQUE,
OwnerUserId bigint NOT NULL REFERENCES ins.AppUser(UserId),
PolicyholderPersonId bigint NOT NULL REFERENCES ins.Person(PersonId),
EffectiveDate date NOT NULL,
ExpiryDate date NOT NULL,
CreatedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
CHECK (ExpiryDate >= EffectiveDate)
);

-- Lịch sử hiệu lực hợp đồng để kiểm tra trạng thái tại ngày khám, thay vì chỉ nhìn trạng thái hiện tại.
CREATE TABLE ins.PolicyStatusPeriod (
PolicyStatusPeriodId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
PolicyId bigint NOT NULL REFERENCES ins.Policy(PolicyId),
StatusCode varchar(20) NOT NULL,
ValidFrom date NOT NULL,
ValidTo date NULL,
Reason nvarchar(500) NULL,
UNIQUE (PolicyId, ValidFrom), CHECK (StatusCode IN ('ACTIVE','SUSPENDED','CANCELLED','EXPIRED')), CHECK (ValidTo IS NULL OR ValidTo >= ValidFrom)
);

-- Thành viên hợp đồng, hỗ trợ nhiều người được bảo hiểm trên một hợp đồng.
CREATE TABLE ins.PolicyMember (
PolicyMemberId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
PolicyId bigint NOT NULL REFERENCES ins.Policy(PolicyId),
PersonId bigint NOT NULL REFERENCES ins.Person(PersonId),
MemberNumber varchar(50) NOT NULL,
RelationshipCode varchar(20) NOT NULL,
CoverageStart date NOT NULL,
CoverageEnd date NOT NULL,
UNIQUE (PolicyId, MemberNumber), UNIQUE (PolicyId, PersonId), CHECK (CoverageEnd >= CoverageStart)
);

-- Danh mục ICD-10 giới hạn cho demo; IsDemo=0 với mã thật. Nhóm bảo hiểm mô phỏng nằm riêng ở RuleDisease.
CREATE TABLE ins.DiseaseCode (
DiseaseCode varchar(20) NOT NULL PRIMARY KEY,
DiseaseName nvarchar(250) NOT NULL,
IsChronic bit NOT NULL DEFAULT 0,
IsDemo bit NOT NULL DEFAULT 1
);

-- Tiền sử bệnh đã khai báo khi tham gia, có ngày khai báo và tài liệu nguồn.
CREATE TABLE ins.HealthDeclaration (
HealthDeclarationId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
PolicyMemberId bigint NOT NULL REFERENCES ins.PolicyMember(PolicyMemberId),
DiseaseCode varchar(20) NULL REFERENCES ins.DiseaseCode(DiseaseCode),
DeclarationText nvarchar(2000) NOT NULL,
DeclaredOn date NOT NULL,
SourceReference nvarchar(500) NULL
);

-- Phiên bản cấu hình nghiệp vụ, thời gian chờ và ngưỡng OCR; phiên bản đã dùng không sửa đè.
CREATE TABLE ins.RuleSet (
RuleSetId int IDENTITY(1,1) NOT NULL PRIMARY KEY,
VersionCode varchar(40) NOT NULL UNIQUE,
Description nvarchar(500) NOT NULL,
CommonWaitingDays smallint NOT NULL DEFAULT 30,
SpecialWaitingDays smallint NOT NULL DEFAULT 365,
OcrReviewThreshold decimal(5,2) NULL,
IsPublished bit NOT NULL DEFAULT 0,
CreatedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
CHECK (CommonWaitingDays >= 0 AND SpecialWaitingDays >= 0), CHECK (OcrReviewThreshold IS NULL OR OcrReviewThreshold BETWEEN 0 AND 100)
);

-- Phân nhóm và loại trừ bệnh theo từng phiên bản quy tắc.
CREATE TABLE ins.RuleDisease (
RuleSetId int NOT NULL REFERENCES ins.RuleSet(RuleSetId),
DiseaseCode varchar(20) NOT NULL REFERENCES ins.DiseaseCode(DiseaseCode),
WaitingClass varchar(10) NOT NULL,
IsExcluded bit NOT NULL DEFAULT 0,
ExclusionReason nvarchar(500) NULL,
PRIMARY KEY (RuleSetId, DiseaseCode), CHECK (WaitingClass IN ('COMMON','SPECIAL'))
);

-- Danh mục từng phép kiểm tra, mã lỗi và mức ưu tiên; tách lỗi ảnh khỏi lỗi sai lệch của Rule 4.3.
CREATE TABLE ins.RuleDefinition (
RuleSetId int NOT NULL REFERENCES ins.RuleSet(RuleSetId),
RuleCode varchar(40) NOT NULL,
SourceRule varchar(10) NOT NULL,
RuleName nvarchar(250) NOT NULL,
FailureCode varchar(80) NOT NULL,
FailureRoute varchar(30) NOT NULL,
Priority tinyint NOT NULL,
CustomerMessage nvarchar(1000) NOT NULL,
PRIMARY KEY (RuleSetId, RuleCode), CHECK ((FailureRoute='PENDING_INFO' AND Priority=1) OR (FailureRoute='AUTO_REJECTED' AND Priority=2) OR (FailureRoute='MANUAL_REVIEW' AND Priority=3))
);

-- Bốn nhóm chứng từ trong tài liệu mới.
CREATE TABLE ins.DocumentType (
DocumentTypeCode varchar(30) NOT NULL PRIMARY KEY,
DisplayName nvarchar(150) NOT NULL,
CHECK (DocumentTypeCode IN ('INVOICE','COST_STATEMENT','PRESCRIPTION','DISCHARGE_SUMMARY'))
);

-- Chứng từ bắt buộc theo Nội trú/Ngoại trú và phiên bản quy tắc.
CREATE TABLE ins.DocumentRequirement (
RuleSetId int NOT NULL REFERENCES ins.RuleSet(RuleSetId),
TreatmentType varchar(15) NOT NULL,
DocumentTypeCode varchar(30) NOT NULL REFERENCES ins.DocumentType(DocumentTypeCode),
MinimumCount smallint NOT NULL DEFAULT 1,
PRIMARY KEY (RuleSetId, TreatmentType, DocumentTypeCode), CHECK (TreatmentType IN ('INPATIENT','OUTPATIENT')), CHECK (MinimumCount > 0)
);

-- Hồ sơ gốc, chủ sở hữu, hàng đợi hiện tại và số phiên bản dữ liệu để ngăn xử lý kết quả cũ.
CREATE TABLE ins.Claim (
ClaimId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
ClaimNumber varchar(50) NOT NULL UNIQUE,
CustomerUserId bigint NOT NULL REFERENCES ins.AppUser(UserId),
PolicyId bigint NOT NULL REFERENCES ins.Policy(PolicyId),
PolicyMemberId bigint NULL REFERENCES ins.PolicyMember(PolicyMemberId),
AssignedStaffId bigint NULL REFERENCES ins.AppUser(UserId),
WorkflowStatus varchar(30) NOT NULL DEFAULT 'DRAFT',
SettlementStage varchar(30) NULL,
CurrentDataVersion int NOT NULL DEFAULT 1,
CreatedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
SubmittedAt datetime2(3) NULL,
UpdatedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
RowVer rowversion NOT NULL,
CHECK (CurrentDataVersion > 0), CHECK (WorkflowStatus IN ('DRAFT','SUBMITTED','PROCESSING','AUTO_REJECTED','PENDING_INFO','MANUAL_REVIEW','PAYMENT_SETTLEMENT','REJECTED','PAID')), CHECK ((WorkflowStatus='PAYMENT_SETTLEMENT' AND SettlementStage IS NOT NULL AND SettlementStage IN ('WAITING_AMOUNT_ENTRY','WAITING_PAYMENT_EXECUTION','PAYMENT_PROCESSING','PAYMENT_FAILED')) OR (WorkflowStatus='PAID' AND SettlementStage IS NOT NULL AND SettlementStage='PAID_SUCCESS') OR (WorkflowStatus NOT IN ('PAYMENT_SETTLEMENT','PAID') AND SettlementStage IS NULL))
);

-- Bản khai bất biến của mỗi lần gửi/bổ sung; giữ thông tin nhận tiền tại đúng lần gửi.
CREATE TABLE ins.ClaimSubmission (
SubmissionId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
ClaimId bigint NOT NULL REFERENCES ins.Claim(ClaimId),
SubmissionNo int NOT NULL,
DataVersion int NOT NULL,
DeclaredPolicyNumber varchar(50) NOT NULL,
DeclaredMemberNumber varchar(50) NOT NULL,
DeclaredFullName nvarchar(150) NOT NULL,
DeclaredIdentityNumber varchar(30) NULL,
TreatmentType varchar(15) NOT NULL,
VisitDate date NULL,
AdmissionDate date NULL,
DischargeDate date NULL,
HospitalName nvarchar(250) NOT NULL,
Province nvarchar(100) NOT NULL,
DiagnosisText nvarchar(2000) NOT NULL,
ClaimAmount decimal(19,2) NOT NULL,
PayeeName nvarchar(150) NOT NULL,
BankCode varchar(30) NOT NULL,
BankName nvarchar(150) NOT NULL,
BankAccountNumber varchar(50) NOT NULL,
ContactPhone varchar(30) NULL,
ContactEmail nvarchar(254) NULL,
SubmittedBy bigint NOT NULL REFERENCES ins.AppUser(UserId),
SubmittedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
UNIQUE (ClaimId, SubmissionNo), UNIQUE (ClaimId, SubmissionId), UNIQUE (SubmissionId, ClaimId, DataVersion), CHECK (SubmissionNo > 0 AND DataVersion > 0 AND ClaimAmount > 0), CHECK ((TreatmentType='OUTPATIENT' AND VisitDate IS NOT NULL AND AdmissionDate IS NULL AND DischargeDate IS NULL) OR (TreatmentType='INPATIENT' AND VisitDate IS NULL AND AdmissionDate IS NOT NULL AND DischargeDate IS NOT NULL AND DischargeDate >= AdmissionDate))
);

-- Mỗi tệp tải lên là một bản bất biến; tệp bổ sung không ghi đè tệp cũ.
CREATE TABLE ins.DocumentFile (
DocumentFileId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
ClaimId bigint NOT NULL REFERENCES ins.Claim(ClaimId),
DocumentTypeCode varchar(30) NOT NULL REFERENCES ins.DocumentType(DocumentTypeCode),
ReplacesFileId bigint NULL,
OriginalFileName nvarchar(260) NOT NULL,
StorageKey nvarchar(500) NOT NULL,
MimeType varchar(80) NOT NULL,
FileSizeBytes bigint NOT NULL,
Sha256 binary(32) NOT NULL,
UploadedBy bigint NOT NULL REFERENCES ins.AppUser(UserId),
UploadedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
UNIQUE (ClaimId, DocumentFileId), FOREIGN KEY (ClaimId, ReplacesFileId) REFERENCES ins.DocumentFile(ClaimId, DocumentFileId), CHECK (ReplacesFileId IS NULL OR ReplacesFileId <> DocumentFileId), CHECK (FileSizeBytes > 0), CHECK (MimeType IN ('image/jpeg','image/png','application/pdf','application/xml','text/xml'))
);

-- Danh sách tệp được sử dụng trong mỗi lần gửi; có thể tái sử dụng tệp không đổi.
CREATE TABLE ins.SubmissionDocument (
SubmissionId bigint NOT NULL,
DocumentFileId bigint NOT NULL,
ClaimId bigint NOT NULL,
PRIMARY KEY (SubmissionId, DocumentFileId), FOREIGN KEY (ClaimId, SubmissionId) REFERENCES ins.ClaimSubmission(ClaimId, SubmissionId), FOREIGN KEY (ClaimId, DocumentFileId) REFERENCES ins.DocumentFile(ClaimId, DocumentFileId)
);

-- Mỗi lần OCR/đọc XML/đọc PDF là một lần xử lý riêng, lưu phiên bản engine và lỗi.
CREATE TABLE ins.ExtractionRun (
ExtractionRunId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
ClaimId bigint NOT NULL,
DocumentFileId bigint NOT NULL,
EngineType varchar(20) NOT NULL,
EngineVersion varchar(100) NOT NULL,
TemplateVersion varchar(100) NULL,
StatusCode varchar(15) NOT NULL,
ConfidenceScore decimal(5,2) NULL,
RawText nvarchar(max) NULL,
RawResultJson nvarchar(max) NULL,
ErrorMessage nvarchar(2000) NULL,
StartedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
CompletedAt datetime2(3) NULL,
UNIQUE (ClaimId, ExtractionRunId), FOREIGN KEY (ClaimId, DocumentFileId) REFERENCES ins.DocumentFile(ClaimId, DocumentFileId), CHECK (EngineType IN ('TESSERACT','PDF_TEXT','XML_PARSER')), CHECK (StatusCode IN ('QUEUED','RUNNING','SUCCEEDED','FAILED')), CHECK (ConfidenceScore IS NULL OR ConfidenceScore BETWEEN 0 AND 100), CHECK (RawResultJson IS NULL OR ISJSON(RawResultJson)=1)
);

-- Giá trị OCR gốc theo trường, trang và vị trí; NULL/thiếu không được coi là khớp.
CREATE TABLE ins.ExtractedField (
ExtractedFieldId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
ExtractionRunId bigint NOT NULL REFERENCES ins.ExtractionRun(ExtractionRunId),
FieldCode varchar(60) NOT NULL,
OccurrenceNo int NOT NULL DEFAULT 1,
PageNumber int NULL,
RawValue nvarchar(2000) NULL,
NormalizedValue nvarchar(2000) NULL,
ConfidenceScore decimal(5,2) NULL,
ValueStatus varchar(15) NOT NULL,
BoundingBoxJson nvarchar(1000) NULL,
UNIQUE (ExtractionRunId, FieldCode, OccurrenceNo), CHECK (OccurrenceNo > 0), CHECK (PageNumber IS NULL OR PageNumber > 0), CHECK (ConfidenceScore IS NULL OR ConfidenceScore BETWEEN 0 AND 100), CHECK (ValueStatus IN ('READ','MISSING','INVALID','LOW_CONFIDENCE')), CHECK (BoundingBoxJson IS NULL OR ISJSON(BoundingBoxJson)=1)
);

-- Dòng chi tiết bảng kê, hóa đơn, đơn thuốc; giữ số lượng, đơn giá, thành tiền và mã bệnh.
CREATE TABLE ins.ExtractedLineItem (
ExtractedLineItemId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
ExtractionRunId bigint NOT NULL REFERENCES ins.ExtractionRun(ExtractionRunId),
[LineNo] int NOT NULL,
Description nvarchar(1000) NULL,
Quantity decimal(18,4) NULL,
UnitPrice decimal(19,2) NULL,
LineAmount decimal(19,2) NULL,
DiseaseCode varchar(20) NULL,
SourceJson nvarchar(max) NULL,
UNIQUE (ExtractionRunId, [LineNo]), CHECK ([LineNo] > 0), CHECK (SourceJson IS NULL OR ISJSON(SourceJson)=1)
);

-- Lịch sử sửa OCR nối tiếp, giữ trước/sau, lý do và người sửa; không sửa giá trị OCR gốc.
CREATE TABLE ins.FieldCorrection (
FieldCorrectionId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
ExtractedFieldId bigint NOT NULL REFERENCES ins.ExtractedField(ExtractedFieldId),
PreviousCorrectionId bigint NULL REFERENCES ins.FieldCorrection(FieldCorrectionId),
OldValue nvarchar(2000) NULL,
NewValue nvarchar(2000) NULL,
Reason nvarchar(1000) NOT NULL,
ChangedBy bigint NOT NULL REFERENCES ins.AppUser(UserId),
ChangedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
UNIQUE (ExtractedFieldId, FieldCorrectionId), FOREIGN KEY (ExtractedFieldId, PreviousCorrectionId) REFERENCES ins.FieldCorrection(ExtractedFieldId, FieldCorrectionId), CHECK (LEN(LTRIM(RTRIM(Reason))) > 0), CHECK (PreviousCorrectionId IS NULL OR PreviousCorrectionId < FieldCorrectionId)
);

-- Lần kiểm tra trên dữ liệu và ruleset xác định; snapshot giữ dữ liệu hiệu dụng, hợp đồng và các correction đã dùng.
CREATE TABLE ins.EvaluationRun (
EvaluationRunId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
ClaimId bigint NOT NULL REFERENCES ins.Claim(ClaimId),
SubmissionId bigint NOT NULL,
DataVersion int NOT NULL,
RuleSetId int NOT NULL REFERENCES ins.RuleSet(RuleSetId),
StatusCode varchar(15) NOT NULL DEFAULT 'RUNNING',
AutoRoute varchar(30) NULL,
PrimaryIssueCode varchar(80) NULL,
InputSnapshotJson nvarchar(max) NOT NULL,
TriggeredBy bigint NULL REFERENCES ins.AppUser(UserId),
StartedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
CompletedAt datetime2(3) NULL,
UNIQUE (EvaluationRunId, RuleSetId), UNIQUE (ClaimId, EvaluationRunId), FOREIGN KEY (ClaimId, SubmissionId) REFERENCES ins.ClaimSubmission(ClaimId, SubmissionId), CHECK (DataVersion > 0), CHECK (StatusCode IN ('RUNNING','COMPLETED','FAILED','OBSOLETE')), CHECK (AutoRoute IS NULL OR AutoRoute IN ('PENDING_INFO','AUTO_REJECTED','MANUAL_REVIEW')), CHECK (ISJSON(InputSnapshotJson)=1)
);

-- Chốt chính xác tệp và lần OCR được dùng cho từng lần kiểm tra.
CREATE TABLE ins.EvaluationDocument (
EvaluationRunId bigint NOT NULL,
ClaimId bigint NOT NULL,
DocumentFileId bigint NOT NULL,
ExtractionRunId bigint NULL,
EffectiveFieldsJson nvarchar(max) NOT NULL,
PRIMARY KEY (EvaluationRunId, DocumentFileId), FOREIGN KEY (ClaimId, EvaluationRunId) REFERENCES ins.EvaluationRun(ClaimId, EvaluationRunId), FOREIGN KEY (ClaimId, DocumentFileId) REFERENCES ins.DocumentFile(ClaimId, DocumentFileId), FOREIGN KEY (ClaimId, ExtractionRunId) REFERENCES ins.ExtractionRun(ClaimId, ExtractionRunId), CHECK (ISJSON(EffectiveFieldsJson)=1)
);

-- Toàn bộ kết quả từng quy tắc, kể cả PASS/UNKNOWN; không gộp nhiều mã lỗi vào một cột.
CREATE TABLE ins.EvaluationResult (
EvaluationResultId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
EvaluationRunId bigint NOT NULL,
RuleSetId int NOT NULL,
RuleCode varchar(40) NOT NULL,
Outcome varchar(20) NOT NULL,
Details nvarchar(2000) NULL,
EvidenceJson nvarchar(max) NULL,
UNIQUE (EvaluationRunId, RuleCode), FOREIGN KEY (EvaluationRunId, RuleSetId) REFERENCES ins.EvaluationRun(EvaluationRunId, RuleSetId), FOREIGN KEY (RuleSetId, RuleCode) REFERENCES ins.RuleDefinition(RuleSetId, RuleCode), CHECK (Outcome IN ('PASS','FAIL','UNKNOWN','NOT_APPLICABLE','ERROR')), CHECK (EvidenceJson IS NULL OR ISJSON(EvidenceJson)=1)
);

-- Đối chiếu từng cặp nguồn của cùng trường; hỗ trợ lời khai–OCR–hợp đồng và giữa chứng từ.
CREATE TABLE ins.ComparisonResult (
ComparisonResultId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
EvaluationRunId bigint NOT NULL REFERENCES ins.EvaluationRun(EvaluationRunId),
FieldCode varchar(60) NOT NULL,
LeftSource varchar(30) NOT NULL,
LeftReference nvarchar(200) NULL,
LeftValue nvarchar(2000) NULL,
RightSource varchar(30) NOT NULL,
RightReference nvarchar(200) NULL,
RightValue nvarchar(2000) NULL,
ResultCode varchar(15) NOT NULL,
Explanation nvarchar(1000) NULL,
CHECK (ResultCode IN ('MATCH','MISMATCH','MISSING','UNKNOWN')), CHECK (ResultCode <> 'MATCH' OR (LeftValue IS NOT NULL AND RightValue IS NOT NULL))
);

-- Hóa đơn hiệu dụng tại một lần kiểm tra; giữ 4 khóa so trùng và tổng tiền. Không đặt UNIQUE trên bộ khóa vì cần lưu hóa đơn trùng.
CREATE TABLE ins.InvoiceSnapshot (
InvoiceSnapshotId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
EvaluationRunId bigint NOT NULL,
ClaimId bigint NOT NULL,
DocumentFileId bigint NOT NULL,
TemplateNumber varchar(40) NULL,
Series varchar(40) NULL,
InvoiceNumber varchar(60) NULL,
SellerTaxCode varchar(30) NULL,
InvoiceDate date NULL,
SellerName nvarchar(250) NULL,
PatientName nvarchar(150) NULL,
TotalAmount decimal(19,2) NULL,
LookupCode varchar(150) NULL,
UNIQUE (EvaluationRunId, DocumentFileId), FOREIGN KEY (ClaimId, EvaluationRunId) REFERENCES ins.EvaluationRun(ClaimId, EvaluationRunId), FOREIGN KEY (ClaimId, DocumentFileId) REFERENCES ins.DocumentFile(ClaimId, DocumentFileId)
);

-- Lịch sử gọi API thuế mô phỏng; lỗi kết nối không đồng nghĩa hóa đơn không tồn tại.
CREATE TABLE ins.TaxVerification (
TaxVerificationId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
InvoiceSnapshotId bigint NOT NULL REFERENCES ins.InvoiceSnapshot(InvoiceSnapshotId),
ModeCode varchar(10) NOT NULL DEFAULT 'MOCK',
StatusCode varchar(20) NOT NULL,
RequestId uniqueidentifier NOT NULL DEFAULT NEWID() UNIQUE,
ResponseJson nvarchar(max) NULL,
CheckedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
CHECK (ModeCode='MOCK'), CHECK (StatusCode IN ('VALID','CANCELLED','REPLACED','NOT_FOUND','UNKNOWN','ERROR')), CHECK (ResponseJson IS NULL OR ISJSON(ResponseJson)=1)
);

-- Các cặp hóa đơn của hai hồ sơ khác nhau bị phát hiện trùng; lưu trạng thái hồ sơ đối chiếu tại lúc kiểm tra.
CREATE TABLE ins.DuplicateMatch (
DuplicateMatchId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
InvoiceSnapshotId bigint NOT NULL REFERENCES ins.InvoiceSnapshot(InvoiceSnapshotId),
MatchedInvoiceSnapshotId bigint NOT NULL REFERENCES ins.InvoiceSnapshot(InvoiceSnapshotId),
MatchedClaimStatus varchar(30) NOT NULL,
MatchBasisJson nvarchar(2000) NOT NULL,
DetectedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
UNIQUE (InvoiceSnapshotId, MatchedInvoiceSnapshotId), CHECK (InvoiceSnapshotId <> MatchedInvoiceSnapshotId), CHECK (ISJSON(MatchBasisJson)=1)
);

-- Quyết định cuối/ngoại lệ của nhân viên gắn với đúng evaluation; không có cột số tiền ở bước duyệt điều kiện.
CREATE TABLE ins.StaffDecision (
StaffDecisionId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
ClaimId bigint NOT NULL,
EvaluationRunId bigint NOT NULL,
ActionCode varchar(30) NOT NULL,
Reason nvarchar(2000) NOT NULL,
CustomerMessage nvarchar(2000) NULL,
DecidedBy bigint NOT NULL REFERENCES ins.AppUser(UserId),
DecidedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
UNIQUE (ClaimId, StaffDecisionId), FOREIGN KEY (ClaimId, EvaluationRunId) REFERENCES ins.EvaluationRun(ClaimId, EvaluationRunId), CHECK (ActionCode IN ('CONFIRM_REJECTION','EXCEPTION_REVIEW','REQUEST_INFO','APPROVE_CONDITIONS','REJECT_MANUAL')), CHECK (LEN(LTRIM(RTRIM(Reason))) > 0)
);

-- Mỗi lần nhân viên gửi yêu cầu bổ sung; liên kết với lần khách trả lời mới.
CREATE TABLE ins.SupplementRequest (
SupplementRequestId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
ClaimId bigint NOT NULL REFERENCES ins.Claim(ClaimId),
StaffDecisionId bigint NOT NULL REFERENCES ins.StaffDecision(StaffDecisionId),
StatusCode varchar(15) NOT NULL DEFAULT 'OPEN',
ResponseSubmissionId bigint NULL,
RequestedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
RespondedAt datetime2(3) NULL,
FOREIGN KEY (ClaimId, StaffDecisionId) REFERENCES ins.StaffDecision(ClaimId, StaffDecisionId), FOREIGN KEY (ClaimId, ResponseSubmissionId) REFERENCES ins.ClaimSubmission(ClaimId, SubmissionId), CHECK (StatusCode IN ('OPEN','RESPONDED','CANCELLED'))
);

-- Các loại giấy tờ cần bổ sung/chụp lại, tách thành từng dòng checklist.
CREATE TABLE ins.SupplementItem (
SupplementItemId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
SupplementRequestId bigint NOT NULL REFERENCES ins.SupplementRequest(SupplementRequestId),
DocumentTypeCode varchar(30) NOT NULL REFERENCES ins.DocumentType(DocumentTypeCode),
IssueCode varchar(80) NOT NULL,
Instruction nvarchar(1000) NOT NULL
);

-- Số tiền được xác định ở Tab 4; mỗi lần sửa tiền là một phiên bản riêng.
CREATE TABLE ins.Settlement (
SettlementId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
ClaimId bigint NOT NULL REFERENCES ins.Claim(ClaimId),
ConditionDecisionId bigint NOT NULL REFERENCES ins.StaffDecision(StaffDecisionId),
VersionNo int NOT NULL,
ApprovedAmount decimal(19,2) NOT NULL,
CurrencyCode char(3) NOT NULL DEFAULT 'VND',
PayeeName nvarchar(150) NOT NULL,
BankCode varchar(30) NOT NULL,
BankName nvarchar(150) NOT NULL,
BankAccountNumber varchar(50) NOT NULL,
CalculationNote nvarchar(2000) NOT NULL,
EnteredBy bigint NOT NULL REFERENCES ins.AppUser(UserId),
EnteredAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
IsCurrent bit NOT NULL DEFAULT 1,
UNIQUE (ClaimId, VersionNo), UNIQUE (ClaimId, SettlementId), FOREIGN KEY (ClaimId, ConditionDecisionId) REFERENCES ins.StaffDecision(ClaimId, StaffDecisionId), CHECK (VersionNo > 0 AND ApprovedAmount > 0), CHECK (CurrencyCode='VND')
);

-- Mỗi lần phát lệnh Mock Bank. Một khóa chống lặp cho mỗi yêu cầu; retry tạo attempt mới khi lần cũ đã thất bại rõ ràng.
CREATE TABLE ins.PaymentAttempt (
PaymentAttemptId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
ClaimId bigint NOT NULL,
SettlementId bigint NOT NULL,
IdempotencyKey uniqueidentifier NOT NULL UNIQUE,
ModeCode varchar(10) NOT NULL DEFAULT 'MOCK',
StatusCode varchar(15) NOT NULL,
ProviderReference varchar(100) NULL,
ResponseJson nvarchar(max) NULL,
InitiatedBy bigint NOT NULL REFERENCES ins.AppUser(UserId),
StartedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
CompletedAt datetime2(3) NULL,
FOREIGN KEY (ClaimId, SettlementId) REFERENCES ins.Settlement(ClaimId, SettlementId), CHECK (ModeCode='MOCK'), CHECK (StatusCode IN ('CREATED','PROCESSING','SUCCEEDED','FAILED','UNKNOWN')), CHECK (ResponseJson IS NULL OR ISJSON(ResponseJson)=1)
);

-- Nhật ký thay đổi trạng thái và chỉnh sửa; append-only ở tầng ứng dụng, không phải nhật ký chống sửa tuyệt đối.
CREATE TABLE ins.ClaimEvent (
ClaimEventId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
ClaimId bigint NOT NULL REFERENCES ins.Claim(ClaimId),
ActorUserId bigint NULL REFERENCES ins.AppUser(UserId),
EventType varchar(50) NOT NULL,
FromStatus varchar(30) NULL,
ToStatus varchar(30) NULL,
ReferenceType varchar(50) NULL,
ReferenceId bigint NULL,
DetailsJson nvarchar(max) NULL,
OccurredAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
CHECK (DetailsJson IS NULL OR ISJSON(DetailsJson)=1)
);

-- Thông báo khách hàng và hàng đợi gửi lại khi gửi lỗi; không để lộ cảnh báo nội bộ cho khách hàng.
CREATE TABLE ins.NotificationOutbox (
NotificationId bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
ClaimId bigint NOT NULL REFERENCES ins.Claim(ClaimId),
RecipientUserId bigint NOT NULL REFERENCES ins.AppUser(UserId),
EventKey varchar(120) NOT NULL,
ChannelCode varchar(10) NOT NULL,
Title nvarchar(200) NOT NULL,
Body nvarchar(2000) NOT NULL,
DeliveryStatus varchar(15) NOT NULL DEFAULT 'PENDING',
AttemptCount int NOT NULL DEFAULT 0,
CreatedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
SentAt datetime2(3) NULL,
ReadAt datetime2(3) NULL,
LastError nvarchar(1000) NULL,
UNIQUE (EventKey, ChannelCode, RecipientUserId), CHECK (ChannelCode IN ('PORTAL','SMS','EMAIL')), CHECK (DeliveryStatus IN ('PENDING','SENT','FAILED')), CHECK (AttemptCount >= 0)
);


CREATE INDEX IX_PolicyStatusPeriod_Event ON ins.PolicyStatusPeriod(PolicyId, ValidFrom, ValidTo) INCLUDE(StatusCode);
CREATE INDEX IX_Claim_Queue ON ins.Claim(WorkflowStatus, SettlementStage, SubmittedAt) INCLUDE(ClaimNumber, CustomerUserId, AssignedStaffId);
CREATE INDEX IX_Claim_Customer ON ins.Claim(CustomerUserId, CreatedAt DESC);
CREATE INDEX IX_Submission_Claim ON ins.ClaimSubmission(ClaimId, SubmissionNo DESC);
CREATE INDEX IX_File_Claim ON ins.DocumentFile(ClaimId, DocumentTypeCode);
CREATE INDEX IX_Extraction_File ON ins.ExtractionRun(DocumentFileId, ExtractionRunId DESC);
CREATE INDEX IX_Correction_Field ON ins.FieldCorrection(ExtractedFieldId, FieldCorrectionId DESC);
CREATE INDEX IX_Evaluation_Claim ON ins.EvaluationRun(ClaimId, EvaluationRunId DESC) INCLUDE(StatusCode, AutoRoute, DataVersion);
CREATE INDEX IX_Invoice_Duplicate ON ins.InvoiceSnapshot(TemplateNumber, Series, InvoiceNumber, SellerTaxCode) INCLUDE(ClaimId, EvaluationRunId);
CREATE INDEX IX_Event_Claim ON ins.ClaimEvent(ClaimId, OccurredAt DESC);
CREATE INDEX IX_Notification_Recipient ON ins.NotificationOutbox(RecipientUserId, ReadAt, CreatedAt DESC);
CREATE UNIQUE INDEX UX_Settlement_Current ON ins.Settlement(ClaimId) WHERE IsCurrent=1;
CREATE UNIQUE INDEX UX_Payment_OneSuccess ON ins.PaymentAttempt(ClaimId) WHERE StatusCode='SUCCEEDED';
CREATE UNIQUE INDEX UX_Payment_OneProcessing ON ins.PaymentAttempt(ClaimId) WHERE StatusCode='PROCESSING';
CREATE UNIQUE INDEX UX_Supplement_Open ON ins.SupplementRequest(ClaimId) WHERE StatusCode='OPEN';
COMMIT;
GO
