# Từ điển dữ liệu SQL Server

Mỗi bảng nằm trong schema `ins`. PK = khóa chính; FK = khóa ngoại. `bigint IDENTITY` là mã nội bộ; mã hồ sơ/hợp đồng/thành viên vẫn là chuỗi riêng. Ngày nghiệp vụ dùng `date`; thời điểm dùng `datetime2(3)` theo UTC. Tiền dùng `decimal(19,2)` và VND.

## Person

Cá nhân: bên mua bảo hiểm hoặc người được bảo hiểm.

| Cột | Kiểu và ràng buộc |
|---|---|
| `PersonId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `FullName` | `nvarchar(150) NOT NULL` |
| `DateOfBirth` | `date NULL` |
| `IdentityNumber` | `varchar(30) NULL` |
| `Phone` | `varchar(30) NULL` |
| `Email` | `nvarchar(254) NULL` |
| `CreatedAt` | `datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()` |

## AppUser

Tài khoản và vai trò ứng dụng; mật khẩu chỉ lưu dạng băm.

| Cột | Kiểu và ràng buộc |
|---|---|
| `UserId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `PersonId` | `bigint NOT NULL REFERENCES ins.Person(PersonId)` |
| `Username` | `nvarchar(100) NOT NULL UNIQUE` |
| `PasswordHash` | `varchar(255) NULL` |
| `RoleCode` | `varchar(20) NOT NULL` |
| `IsEnabled` | `bit NOT NULL DEFAULT 0` |
| `CreatedAt` | `datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()` |

Ràng buộc bảng:

```sql
CHECK (RoleCode IN ('CUSTOMER','STAFF','ASSESSOR','FINANCE','ADMIN'))
```

## Policy

Hợp đồng và chủ hợp đồng; trạng thái theo thời gian nằm ở PolicyStatusPeriod.

| Cột | Kiểu và ràng buộc |
|---|---|
| `PolicyId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `PolicyNumber` | `varchar(50) NOT NULL UNIQUE` |
| `OwnerUserId` | `bigint NOT NULL REFERENCES ins.AppUser(UserId)` |
| `PolicyholderPersonId` | `bigint NOT NULL REFERENCES ins.Person(PersonId)` |
| `EffectiveDate` | `date NOT NULL` |
| `ExpiryDate` | `date NOT NULL` |
| `CreatedAt` | `datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()` |

Ràng buộc bảng:

```sql
CHECK (ExpiryDate >= EffectiveDate)
```

## PolicyStatusPeriod

Lịch sử hiệu lực hợp đồng để kiểm tra trạng thái tại ngày khám, thay vì chỉ nhìn trạng thái hiện tại.

| Cột | Kiểu và ràng buộc |
|---|---|
| `PolicyStatusPeriodId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `PolicyId` | `bigint NOT NULL REFERENCES ins.Policy(PolicyId)` |
| `StatusCode` | `varchar(20) NOT NULL` |
| `ValidFrom` | `date NOT NULL` |
| `ValidTo` | `date NULL` |
| `Reason` | `nvarchar(500) NULL` |

Ràng buộc bảng:

```sql
UNIQUE (PolicyId, ValidFrom), CHECK (StatusCode IN ('ACTIVE','SUSPENDED','CANCELLED','EXPIRED')), CHECK (ValidTo IS NULL OR ValidTo >= ValidFrom)
```

## PolicyMember

Thành viên hợp đồng, hỗ trợ nhiều người được bảo hiểm trên một hợp đồng.

| Cột | Kiểu và ràng buộc |
|---|---|
| `PolicyMemberId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `PolicyId` | `bigint NOT NULL REFERENCES ins.Policy(PolicyId)` |
| `PersonId` | `bigint NOT NULL REFERENCES ins.Person(PersonId)` |
| `MemberNumber` | `varchar(50) NOT NULL` |
| `RelationshipCode` | `varchar(20) NOT NULL` |
| `CoverageStart` | `date NOT NULL` |
| `CoverageEnd` | `date NOT NULL` |

Ràng buộc bảng:

```sql
UNIQUE (PolicyId, MemberNumber), UNIQUE (PolicyId, PersonId), CHECK (CoverageEnd >= CoverageStart)
```

## DiseaseCode

Danh mục ICD-10 giới hạn cho demo; IsDemo=0 với mã thật. Nhóm bảo hiểm mô phỏng nằm riêng ở RuleDisease.

| Cột | Kiểu và ràng buộc |
|---|---|
| `DiseaseCode` | `varchar(20) NOT NULL PRIMARY KEY` |
| `DiseaseName` | `nvarchar(250) NOT NULL` |
| `IsChronic` | `bit NOT NULL DEFAULT 0` |
| `IsDemo` | `bit NOT NULL DEFAULT 1` |

## HealthDeclaration

Tiền sử bệnh đã khai báo khi tham gia, có ngày khai báo và tài liệu nguồn.

| Cột | Kiểu và ràng buộc |
|---|---|
| `HealthDeclarationId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `PolicyMemberId` | `bigint NOT NULL REFERENCES ins.PolicyMember(PolicyMemberId)` |
| `DiseaseCode` | `varchar(20) NULL REFERENCES ins.DiseaseCode(DiseaseCode)` |
| `DeclarationText` | `nvarchar(2000) NOT NULL` |
| `DeclaredOn` | `date NOT NULL` |
| `SourceReference` | `nvarchar(500) NULL` |

## RuleSet

Phiên bản cấu hình nghiệp vụ, thời gian chờ và ngưỡng OCR; phiên bản đã dùng không sửa đè.

| Cột | Kiểu và ràng buộc |
|---|---|
| `RuleSetId` | `int IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `VersionCode` | `varchar(40) NOT NULL UNIQUE` |
| `Description` | `nvarchar(500) NOT NULL` |
| `CommonWaitingDays` | `smallint NOT NULL DEFAULT 30` |
| `SpecialWaitingDays` | `smallint NOT NULL DEFAULT 365` |
| `OcrReviewThreshold` | `decimal(5,2) NULL` |
| `IsPublished` | `bit NOT NULL DEFAULT 0` |
| `CreatedAt` | `datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()` |

Ràng buộc bảng:

```sql
CHECK (CommonWaitingDays >= 0 AND SpecialWaitingDays >= 0), CHECK (OcrReviewThreshold IS NULL OR OcrReviewThreshold BETWEEN 0 AND 100)
```

## RuleDisease

Phân nhóm và loại trừ bệnh theo từng phiên bản quy tắc.

| Cột | Kiểu và ràng buộc |
|---|---|
| `RuleSetId` | `int NOT NULL REFERENCES ins.RuleSet(RuleSetId)` |
| `DiseaseCode` | `varchar(20) NOT NULL REFERENCES ins.DiseaseCode(DiseaseCode)` |
| `WaitingClass` | `varchar(10) NOT NULL` |
| `IsExcluded` | `bit NOT NULL DEFAULT 0` |
| `ExclusionReason` | `nvarchar(500) NULL` |

Ràng buộc bảng:

```sql
PRIMARY KEY (RuleSetId, DiseaseCode), CHECK (WaitingClass IN ('COMMON','SPECIAL'))
```

## RuleDefinition

Danh mục từng phép kiểm tra, mã lỗi và mức ưu tiên; tách lỗi ảnh khỏi lỗi sai lệch của Rule 4.3.

| Cột | Kiểu và ràng buộc |
|---|---|
| `RuleSetId` | `int NOT NULL REFERENCES ins.RuleSet(RuleSetId)` |
| `RuleCode` | `varchar(40) NOT NULL` |
| `SourceRule` | `varchar(10) NOT NULL` |
| `RuleName` | `nvarchar(250) NOT NULL` |
| `FailureCode` | `varchar(80) NOT NULL` |
| `FailureRoute` | `varchar(30) NOT NULL` |
| `Priority` | `tinyint NOT NULL` |
| `CustomerMessage` | `nvarchar(1000) NOT NULL` |

Ràng buộc bảng:

```sql
PRIMARY KEY (RuleSetId, RuleCode), CHECK ((FailureRoute='PENDING_INFO' AND Priority=1) OR (FailureRoute='AUTO_REJECTED' AND Priority=2) OR (FailureRoute='MANUAL_REVIEW' AND Priority=3))
```

## DocumentType

Bốn nhóm chứng từ trong tài liệu mới.

| Cột | Kiểu và ràng buộc |
|---|---|
| `DocumentTypeCode` | `varchar(30) NOT NULL PRIMARY KEY` |
| `DisplayName` | `nvarchar(150) NOT NULL` |

Ràng buộc bảng:

```sql
CHECK (DocumentTypeCode IN ('INVOICE','COST_STATEMENT','PRESCRIPTION','DISCHARGE_SUMMARY'))
```

## DocumentRequirement

Chứng từ bắt buộc theo Nội trú/Ngoại trú và phiên bản quy tắc.

| Cột | Kiểu và ràng buộc |
|---|---|
| `RuleSetId` | `int NOT NULL REFERENCES ins.RuleSet(RuleSetId)` |
| `TreatmentType` | `varchar(15) NOT NULL` |
| `DocumentTypeCode` | `varchar(30) NOT NULL REFERENCES ins.DocumentType(DocumentTypeCode)` |
| `MinimumCount` | `smallint NOT NULL DEFAULT 1` |

Ràng buộc bảng:

```sql
PRIMARY KEY (RuleSetId, TreatmentType, DocumentTypeCode), CHECK (TreatmentType IN ('INPATIENT','OUTPATIENT')), CHECK (MinimumCount > 0)
```

## Claim

Hồ sơ gốc, chủ sở hữu, hàng đợi hiện tại và số phiên bản dữ liệu để ngăn xử lý kết quả cũ.

| Cột | Kiểu và ràng buộc |
|---|---|
| `ClaimId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `ClaimNumber` | `varchar(50) NOT NULL UNIQUE` |
| `CustomerUserId` | `bigint NOT NULL REFERENCES ins.AppUser(UserId)` |
| `PolicyId` | `bigint NOT NULL REFERENCES ins.Policy(PolicyId)` |
| `PolicyMemberId` | `bigint NULL REFERENCES ins.PolicyMember(PolicyMemberId)` |
| `AssignedStaffId` | `bigint NULL REFERENCES ins.AppUser(UserId)` |
| `WorkflowStatus` | `varchar(30) NOT NULL DEFAULT 'DRAFT'` |
| `SettlementStage` | `varchar(30) NULL` |
| `CurrentDataVersion` | `int NOT NULL DEFAULT 1` |
| `CreatedAt` | `datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()` |
| `SubmittedAt` | `datetime2(3) NULL` |
| `UpdatedAt` | `datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()` |
| `RowVer` | `rowversion NOT NULL` |

Ràng buộc bảng:

```sql
CHECK (CurrentDataVersion > 0), CHECK (WorkflowStatus IN ('DRAFT','SUBMITTED','PROCESSING','AUTO_REJECTED','PENDING_INFO','MANUAL_REVIEW','PAYMENT_SETTLEMENT','REJECTED','PAID')), CHECK ((WorkflowStatus='PAYMENT_SETTLEMENT' AND SettlementStage IS NOT NULL AND SettlementStage IN ('WAITING_AMOUNT_ENTRY','WAITING_PAYMENT_EXECUTION','PAYMENT_PROCESSING','PAYMENT_FAILED')) OR (WorkflowStatus='PAID' AND SettlementStage IS NOT NULL AND SettlementStage='PAID_SUCCESS') OR (WorkflowStatus NOT IN ('PAYMENT_SETTLEMENT','PAID') AND SettlementStage IS NULL))
```

## ClaimSubmission

Bản khai bất biến của mỗi lần gửi/bổ sung; giữ thông tin nhận tiền tại đúng lần gửi.

| Cột | Kiểu và ràng buộc |
|---|---|
| `SubmissionId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `ClaimId` | `bigint NOT NULL REFERENCES ins.Claim(ClaimId)` |
| `SubmissionNo` | `int NOT NULL` |
| `DataVersion` | `int NOT NULL` |
| `DeclaredPolicyNumber` | `varchar(50) NOT NULL` |
| `DeclaredMemberNumber` | `varchar(50) NOT NULL` |
| `DeclaredFullName` | `nvarchar(150) NOT NULL` |
| `DeclaredIdentityNumber` | `varchar(30) NULL` |
| `TreatmentType` | `varchar(15) NOT NULL` |
| `VisitDate` | `date NULL` |
| `AdmissionDate` | `date NULL` |
| `DischargeDate` | `date NULL` |
| `HospitalName` | `nvarchar(250) NOT NULL` |
| `Province` | `nvarchar(100) NOT NULL` |
| `DiagnosisText` | `nvarchar(2000) NOT NULL` |
| `ClaimAmount` | `decimal(19,2) NOT NULL` |
| `PayeeName` | `nvarchar(150) NOT NULL` |
| `BankCode` | `varchar(30) NOT NULL` |
| `BankName` | `nvarchar(150) NOT NULL` |
| `BankAccountNumber` | `varchar(50) NOT NULL` |
| `ContactPhone` | `varchar(30) NULL` |
| `ContactEmail` | `nvarchar(254) NULL` |
| `SubmittedBy` | `bigint NOT NULL REFERENCES ins.AppUser(UserId)` |
| `SubmittedAt` | `datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()` |

Ràng buộc bảng:

```sql
UNIQUE (ClaimId, SubmissionNo), UNIQUE (ClaimId, SubmissionId), UNIQUE (SubmissionId, ClaimId, DataVersion), CHECK (SubmissionNo > 0 AND DataVersion > 0 AND ClaimAmount > 0), CHECK ((TreatmentType='OUTPATIENT' AND VisitDate IS NOT NULL AND AdmissionDate IS NULL AND DischargeDate IS NULL) OR (TreatmentType='INPATIENT' AND VisitDate IS NULL AND AdmissionDate IS NOT NULL AND DischargeDate IS NOT NULL AND DischargeDate >= AdmissionDate))
```

## DocumentFile

Mỗi tệp tải lên là một bản bất biến; tệp bổ sung không ghi đè tệp cũ.

| Cột | Kiểu và ràng buộc |
|---|---|
| `DocumentFileId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `ClaimId` | `bigint NOT NULL REFERENCES ins.Claim(ClaimId)` |
| `DocumentTypeCode` | `varchar(30) NOT NULL REFERENCES ins.DocumentType(DocumentTypeCode)` |
| `ReplacesFileId` | `bigint NULL` |
| `OriginalFileName` | `nvarchar(260) NOT NULL` |
| `StorageKey` | `nvarchar(500) NOT NULL` |
| `MimeType` | `varchar(80) NOT NULL` |
| `FileSizeBytes` | `bigint NOT NULL` |
| `Sha256` | `binary(32) NOT NULL` |
| `UploadedBy` | `bigint NOT NULL REFERENCES ins.AppUser(UserId)` |
| `UploadedAt` | `datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()` |

Ràng buộc bảng:

```sql
UNIQUE (ClaimId, DocumentFileId), FOREIGN KEY (ClaimId, ReplacesFileId) REFERENCES ins.DocumentFile(ClaimId, DocumentFileId), CHECK (ReplacesFileId IS NULL OR ReplacesFileId <> DocumentFileId), CHECK (FileSizeBytes > 0), CHECK (MimeType IN ('image/jpeg','image/png','application/pdf','application/xml','text/xml'))
```

## SubmissionDocument

Danh sách tệp được sử dụng trong mỗi lần gửi; có thể tái sử dụng tệp không đổi.

| Cột | Kiểu và ràng buộc |
|---|---|
| `SubmissionId` | `bigint NOT NULL` |
| `DocumentFileId` | `bigint NOT NULL` |
| `ClaimId` | `bigint NOT NULL` |

Ràng buộc bảng:

```sql
PRIMARY KEY (SubmissionId, DocumentFileId), FOREIGN KEY (ClaimId, SubmissionId) REFERENCES ins.ClaimSubmission(ClaimId, SubmissionId), FOREIGN KEY (ClaimId, DocumentFileId) REFERENCES ins.DocumentFile(ClaimId, DocumentFileId)
```

## ExtractionRun

Mỗi lần OCR/đọc XML/đọc PDF là một lần xử lý riêng, lưu phiên bản engine và lỗi.

| Cột | Kiểu và ràng buộc |
|---|---|
| `ExtractionRunId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `ClaimId` | `bigint NOT NULL` |
| `DocumentFileId` | `bigint NOT NULL` |
| `EngineType` | `varchar(20) NOT NULL` |
| `EngineVersion` | `varchar(100) NOT NULL` |
| `TemplateVersion` | `varchar(100) NULL` |
| `StatusCode` | `varchar(15) NOT NULL` |
| `ConfidenceScore` | `decimal(5,2) NULL` |
| `RawText` | `nvarchar(max) NULL` |
| `RawResultJson` | `nvarchar(max) NULL` |
| `ErrorMessage` | `nvarchar(2000) NULL` |
| `StartedAt` | `datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()` |
| `CompletedAt` | `datetime2(3) NULL` |

Ràng buộc bảng:

```sql
UNIQUE (ClaimId, ExtractionRunId), FOREIGN KEY (ClaimId, DocumentFileId) REFERENCES ins.DocumentFile(ClaimId, DocumentFileId), CHECK (EngineType IN ('TESSERACT','PDF_TEXT','XML_PARSER')), CHECK (StatusCode IN ('QUEUED','RUNNING','SUCCEEDED','FAILED')), CHECK (ConfidenceScore IS NULL OR ConfidenceScore BETWEEN 0 AND 100), CHECK (RawResultJson IS NULL OR ISJSON(RawResultJson)=1)
```

## ExtractedField

Giá trị OCR gốc theo trường, trang và vị trí; NULL/thiếu không được coi là khớp.

| Cột | Kiểu và ràng buộc |
|---|---|
| `ExtractedFieldId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `ExtractionRunId` | `bigint NOT NULL REFERENCES ins.ExtractionRun(ExtractionRunId)` |
| `FieldCode` | `varchar(60) NOT NULL` |
| `OccurrenceNo` | `int NOT NULL DEFAULT 1` |
| `PageNumber` | `int NULL` |
| `RawValue` | `nvarchar(2000) NULL` |
| `NormalizedValue` | `nvarchar(2000) NULL` |
| `ConfidenceScore` | `decimal(5,2) NULL` |
| `ValueStatus` | `varchar(15) NOT NULL` |
| `BoundingBoxJson` | `nvarchar(1000) NULL` |

Ràng buộc bảng:

```sql
UNIQUE (ExtractionRunId, FieldCode, OccurrenceNo), CHECK (OccurrenceNo > 0), CHECK (PageNumber IS NULL OR PageNumber > 0), CHECK (ConfidenceScore IS NULL OR ConfidenceScore BETWEEN 0 AND 100), CHECK (ValueStatus IN ('READ','MISSING','INVALID','LOW_CONFIDENCE')), CHECK (BoundingBoxJson IS NULL OR ISJSON(BoundingBoxJson)=1)
```

## ExtractedLineItem

Dòng chi tiết bảng kê, hóa đơn, đơn thuốc; giữ số lượng, đơn giá, thành tiền và mã bệnh.

| Cột | Kiểu và ràng buộc |
|---|---|
| `ExtractedLineItemId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `ExtractionRunId` | `bigint NOT NULL REFERENCES ins.ExtractionRun(ExtractionRunId)` |
| `[LineNo]` | `int NOT NULL` |
| `Description` | `nvarchar(1000) NULL` |
| `Quantity` | `decimal(18,4) NULL` |
| `UnitPrice` | `decimal(19,2) NULL` |
| `LineAmount` | `decimal(19,2) NULL` |
| `DiseaseCode` | `varchar(20) NULL` |
| `SourceJson` | `nvarchar(max) NULL` |

Ràng buộc bảng:

```sql
UNIQUE (ExtractionRunId, [LineNo]), CHECK ([LineNo] > 0), CHECK (SourceJson IS NULL OR ISJSON(SourceJson)=1)
```

## FieldCorrection

Lịch sử sửa OCR nối tiếp, giữ trước/sau, lý do và người sửa; không sửa giá trị OCR gốc.

| Cột | Kiểu và ràng buộc |
|---|---|
| `FieldCorrectionId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `ExtractedFieldId` | `bigint NOT NULL REFERENCES ins.ExtractedField(ExtractedFieldId)` |
| `PreviousCorrectionId` | `bigint NULL REFERENCES ins.FieldCorrection(FieldCorrectionId)` |
| `OldValue` | `nvarchar(2000) NULL` |
| `NewValue` | `nvarchar(2000) NULL` |
| `Reason` | `nvarchar(1000) NOT NULL` |
| `ChangedBy` | `bigint NOT NULL REFERENCES ins.AppUser(UserId)` |
| `ChangedAt` | `datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()` |

Ràng buộc bảng:

```sql
UNIQUE (ExtractedFieldId, FieldCorrectionId), FOREIGN KEY (ExtractedFieldId, PreviousCorrectionId) REFERENCES ins.FieldCorrection(ExtractedFieldId, FieldCorrectionId), CHECK (LEN(LTRIM(RTRIM(Reason))) > 0), CHECK (PreviousCorrectionId IS NULL OR PreviousCorrectionId < FieldCorrectionId)
```

## EvaluationRun

Lần kiểm tra trên dữ liệu và ruleset xác định; snapshot giữ dữ liệu hiệu dụng, hợp đồng và các correction đã dùng.

| Cột | Kiểu và ràng buộc |
|---|---|
| `EvaluationRunId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `ClaimId` | `bigint NOT NULL REFERENCES ins.Claim(ClaimId)` |
| `SubmissionId` | `bigint NOT NULL` |
| `DataVersion` | `int NOT NULL` |
| `RuleSetId` | `int NOT NULL REFERENCES ins.RuleSet(RuleSetId)` |
| `StatusCode` | `varchar(15) NOT NULL DEFAULT 'RUNNING'` |
| `AutoRoute` | `varchar(30) NULL` |
| `PrimaryIssueCode` | `varchar(80) NULL` |
| `InputSnapshotJson` | `nvarchar(max) NOT NULL` |
| `TriggeredBy` | `bigint NULL REFERENCES ins.AppUser(UserId)` |
| `StartedAt` | `datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()` |
| `CompletedAt` | `datetime2(3) NULL` |

Ràng buộc bảng:

```sql
UNIQUE (EvaluationRunId, RuleSetId), UNIQUE (ClaimId, EvaluationRunId), FOREIGN KEY (ClaimId, SubmissionId) REFERENCES ins.ClaimSubmission(ClaimId, SubmissionId), CHECK (DataVersion > 0), CHECK (StatusCode IN ('RUNNING','COMPLETED','FAILED','OBSOLETE')), CHECK (AutoRoute IS NULL OR AutoRoute IN ('PENDING_INFO','AUTO_REJECTED','MANUAL_REVIEW')), CHECK (ISJSON(InputSnapshotJson)=1)
```

## EvaluationDocument

Chốt chính xác tệp và lần OCR được dùng cho từng lần kiểm tra.

| Cột | Kiểu và ràng buộc |
|---|---|
| `EvaluationRunId` | `bigint NOT NULL` |
| `ClaimId` | `bigint NOT NULL` |
| `DocumentFileId` | `bigint NOT NULL` |
| `ExtractionRunId` | `bigint NULL` |
| `EffectiveFieldsJson` | `nvarchar(max) NOT NULL` |

Ràng buộc bảng:

```sql
PRIMARY KEY (EvaluationRunId, DocumentFileId), FOREIGN KEY (ClaimId, EvaluationRunId) REFERENCES ins.EvaluationRun(ClaimId, EvaluationRunId), FOREIGN KEY (ClaimId, DocumentFileId) REFERENCES ins.DocumentFile(ClaimId, DocumentFileId), FOREIGN KEY (ClaimId, ExtractionRunId) REFERENCES ins.ExtractionRun(ClaimId, ExtractionRunId), CHECK (ISJSON(EffectiveFieldsJson)=1)
```

## EvaluationResult

Toàn bộ kết quả từng quy tắc, kể cả PASS/UNKNOWN; không gộp nhiều mã lỗi vào một cột.

| Cột | Kiểu và ràng buộc |
|---|---|
| `EvaluationResultId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `EvaluationRunId` | `bigint NOT NULL` |
| `RuleSetId` | `int NOT NULL` |
| `RuleCode` | `varchar(40) NOT NULL` |
| `Outcome` | `varchar(20) NOT NULL` |
| `Details` | `nvarchar(2000) NULL` |
| `EvidenceJson` | `nvarchar(max) NULL` |

Ràng buộc bảng:

```sql
UNIQUE (EvaluationRunId, RuleCode), FOREIGN KEY (EvaluationRunId, RuleSetId) REFERENCES ins.EvaluationRun(EvaluationRunId, RuleSetId), FOREIGN KEY (RuleSetId, RuleCode) REFERENCES ins.RuleDefinition(RuleSetId, RuleCode), CHECK (Outcome IN ('PASS','FAIL','UNKNOWN','NOT_APPLICABLE','ERROR')), CHECK (EvidenceJson IS NULL OR ISJSON(EvidenceJson)=1)
```

## ComparisonResult

Đối chiếu từng cặp nguồn của cùng trường; hỗ trợ lời khai–OCR–hợp đồng và giữa chứng từ.

| Cột | Kiểu và ràng buộc |
|---|---|
| `ComparisonResultId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `EvaluationRunId` | `bigint NOT NULL REFERENCES ins.EvaluationRun(EvaluationRunId)` |
| `FieldCode` | `varchar(60) NOT NULL` |
| `LeftSource` | `varchar(30) NOT NULL` |
| `LeftReference` | `nvarchar(200) NULL` |
| `LeftValue` | `nvarchar(2000) NULL` |
| `RightSource` | `varchar(30) NOT NULL` |
| `RightReference` | `nvarchar(200) NULL` |
| `RightValue` | `nvarchar(2000) NULL` |
| `ResultCode` | `varchar(15) NOT NULL` |
| `Explanation` | `nvarchar(1000) NULL` |

Ràng buộc bảng:

```sql
CHECK (ResultCode IN ('MATCH','MISMATCH','MISSING','UNKNOWN')), CHECK (ResultCode <> 'MATCH' OR (LeftValue IS NOT NULL AND RightValue IS NOT NULL))
```

## InvoiceSnapshot

Hóa đơn hiệu dụng tại một lần kiểm tra; giữ 4 khóa so trùng và tổng tiền. Không đặt UNIQUE trên bộ khóa vì cần lưu hóa đơn trùng.

| Cột | Kiểu và ràng buộc |
|---|---|
| `InvoiceSnapshotId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `EvaluationRunId` | `bigint NOT NULL` |
| `ClaimId` | `bigint NOT NULL` |
| `DocumentFileId` | `bigint NOT NULL` |
| `TemplateNumber` | `varchar(40) NULL` |
| `Series` | `varchar(40) NULL` |
| `InvoiceNumber` | `varchar(60) NULL` |
| `SellerTaxCode` | `varchar(30) NULL` |
| `InvoiceDate` | `date NULL` |
| `SellerName` | `nvarchar(250) NULL` |
| `PatientName` | `nvarchar(150) NULL` |
| `TotalAmount` | `decimal(19,2) NULL` |
| `LookupCode` | `varchar(150) NULL` |

Ràng buộc bảng:

```sql
UNIQUE (EvaluationRunId, DocumentFileId), FOREIGN KEY (ClaimId, EvaluationRunId) REFERENCES ins.EvaluationRun(ClaimId, EvaluationRunId), FOREIGN KEY (ClaimId, DocumentFileId) REFERENCES ins.DocumentFile(ClaimId, DocumentFileId)
```

## TaxVerification

Lịch sử gọi API thuế mô phỏng; lỗi kết nối không đồng nghĩa hóa đơn không tồn tại.

| Cột | Kiểu và ràng buộc |
|---|---|
| `TaxVerificationId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `InvoiceSnapshotId` | `bigint NOT NULL REFERENCES ins.InvoiceSnapshot(InvoiceSnapshotId)` |
| `ModeCode` | `varchar(10) NOT NULL DEFAULT 'MOCK'` |
| `StatusCode` | `varchar(20) NOT NULL` |
| `RequestId` | `uniqueidentifier NOT NULL DEFAULT NEWID() UNIQUE` |
| `ResponseJson` | `nvarchar(max) NULL` |
| `CheckedAt` | `datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()` |

Ràng buộc bảng:

```sql
CHECK (ModeCode='MOCK'), CHECK (StatusCode IN ('VALID','CANCELLED','REPLACED','NOT_FOUND','UNKNOWN','ERROR')), CHECK (ResponseJson IS NULL OR ISJSON(ResponseJson)=1)
```

## DuplicateMatch

Các cặp hóa đơn của hai hồ sơ khác nhau bị phát hiện trùng; lưu trạng thái hồ sơ đối chiếu tại lúc kiểm tra.

| Cột | Kiểu và ràng buộc |
|---|---|
| `DuplicateMatchId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `InvoiceSnapshotId` | `bigint NOT NULL REFERENCES ins.InvoiceSnapshot(InvoiceSnapshotId)` |
| `MatchedInvoiceSnapshotId` | `bigint NOT NULL REFERENCES ins.InvoiceSnapshot(InvoiceSnapshotId)` |
| `MatchedClaimStatus` | `varchar(30) NOT NULL` |
| `MatchBasisJson` | `nvarchar(2000) NOT NULL` |
| `DetectedAt` | `datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()` |

Ràng buộc bảng:

```sql
UNIQUE (InvoiceSnapshotId, MatchedInvoiceSnapshotId), CHECK (InvoiceSnapshotId <> MatchedInvoiceSnapshotId), CHECK (ISJSON(MatchBasisJson)=1)
```

## StaffDecision

Quyết định cuối/ngoại lệ của nhân viên gắn với đúng evaluation; không có cột số tiền ở bước duyệt điều kiện.

| Cột | Kiểu và ràng buộc |
|---|---|
| `StaffDecisionId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `ClaimId` | `bigint NOT NULL` |
| `EvaluationRunId` | `bigint NOT NULL` |
| `ActionCode` | `varchar(30) NOT NULL` |
| `Reason` | `nvarchar(2000) NOT NULL` |
| `CustomerMessage` | `nvarchar(2000) NULL` |
| `DecidedBy` | `bigint NOT NULL REFERENCES ins.AppUser(UserId)` |
| `DecidedAt` | `datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()` |

Ràng buộc bảng:

```sql
UNIQUE (ClaimId, StaffDecisionId), FOREIGN KEY (ClaimId, EvaluationRunId) REFERENCES ins.EvaluationRun(ClaimId, EvaluationRunId), CHECK (ActionCode IN ('CONFIRM_REJECTION','EXCEPTION_REVIEW','REQUEST_INFO','APPROVE_CONDITIONS','REJECT_MANUAL')), CHECK (LEN(LTRIM(RTRIM(Reason))) > 0)
```

## SupplementRequest

Mỗi lần nhân viên gửi yêu cầu bổ sung; liên kết với lần khách trả lời mới.

| Cột | Kiểu và ràng buộc |
|---|---|
| `SupplementRequestId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `ClaimId` | `bigint NOT NULL REFERENCES ins.Claim(ClaimId)` |
| `StaffDecisionId` | `bigint NOT NULL REFERENCES ins.StaffDecision(StaffDecisionId)` |
| `StatusCode` | `varchar(15) NOT NULL DEFAULT 'OPEN'` |
| `ResponseSubmissionId` | `bigint NULL` |
| `RequestedAt` | `datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()` |
| `RespondedAt` | `datetime2(3) NULL` |

Ràng buộc bảng:

```sql
FOREIGN KEY (ClaimId, StaffDecisionId) REFERENCES ins.StaffDecision(ClaimId, StaffDecisionId), FOREIGN KEY (ClaimId, ResponseSubmissionId) REFERENCES ins.ClaimSubmission(ClaimId, SubmissionId), CHECK (StatusCode IN ('OPEN','RESPONDED','CANCELLED'))
```

## SupplementItem

Các loại giấy tờ cần bổ sung/chụp lại, tách thành từng dòng checklist.

| Cột | Kiểu và ràng buộc |
|---|---|
| `SupplementItemId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `SupplementRequestId` | `bigint NOT NULL REFERENCES ins.SupplementRequest(SupplementRequestId)` |
| `DocumentTypeCode` | `varchar(30) NOT NULL REFERENCES ins.DocumentType(DocumentTypeCode)` |
| `IssueCode` | `varchar(80) NOT NULL` |
| `Instruction` | `nvarchar(1000) NOT NULL` |

## Settlement

Số tiền được xác định ở Tab 4; mỗi lần sửa tiền là một phiên bản riêng.

| Cột | Kiểu và ràng buộc |
|---|---|
| `SettlementId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `ClaimId` | `bigint NOT NULL REFERENCES ins.Claim(ClaimId)` |
| `ConditionDecisionId` | `bigint NOT NULL REFERENCES ins.StaffDecision(StaffDecisionId)` |
| `VersionNo` | `int NOT NULL` |
| `ApprovedAmount` | `decimal(19,2) NOT NULL` |
| `CurrencyCode` | `char(3) NOT NULL DEFAULT 'VND'` |
| `PayeeName` | `nvarchar(150) NOT NULL` |
| `BankCode` | `varchar(30) NOT NULL` |
| `BankName` | `nvarchar(150) NOT NULL` |
| `BankAccountNumber` | `varchar(50) NOT NULL` |
| `CalculationNote` | `nvarchar(2000) NOT NULL` |
| `EnteredBy` | `bigint NOT NULL REFERENCES ins.AppUser(UserId)` |
| `EnteredAt` | `datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()` |
| `IsCurrent` | `bit NOT NULL DEFAULT 1` |

Ràng buộc bảng:

```sql
UNIQUE (ClaimId, VersionNo), UNIQUE (ClaimId, SettlementId), FOREIGN KEY (ClaimId, ConditionDecisionId) REFERENCES ins.StaffDecision(ClaimId, StaffDecisionId), CHECK (VersionNo > 0 AND ApprovedAmount > 0), CHECK (CurrencyCode='VND')
```

## PaymentAttempt

Mỗi lần phát lệnh Mock Bank. Một khóa chống lặp cho mỗi yêu cầu; retry tạo attempt mới khi lần cũ đã thất bại rõ ràng.

| Cột | Kiểu và ràng buộc |
|---|---|
| `PaymentAttemptId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `ClaimId` | `bigint NOT NULL` |
| `SettlementId` | `bigint NOT NULL` |
| `IdempotencyKey` | `uniqueidentifier NOT NULL UNIQUE` |
| `ModeCode` | `varchar(10) NOT NULL DEFAULT 'MOCK'` |
| `StatusCode` | `varchar(15) NOT NULL` |
| `ProviderReference` | `varchar(100) NULL` |
| `ResponseJson` | `nvarchar(max) NULL` |
| `InitiatedBy` | `bigint NOT NULL REFERENCES ins.AppUser(UserId)` |
| `StartedAt` | `datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()` |
| `CompletedAt` | `datetime2(3) NULL` |

Ràng buộc bảng:

```sql
FOREIGN KEY (ClaimId, SettlementId) REFERENCES ins.Settlement(ClaimId, SettlementId), CHECK (ModeCode='MOCK'), CHECK (StatusCode IN ('CREATED','PROCESSING','SUCCEEDED','FAILED','UNKNOWN')), CHECK (ResponseJson IS NULL OR ISJSON(ResponseJson)=1)
```

## ClaimEvent

Nhật ký thay đổi trạng thái và chỉnh sửa; append-only ở tầng ứng dụng, không phải nhật ký chống sửa tuyệt đối.

| Cột | Kiểu và ràng buộc |
|---|---|
| `ClaimEventId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `ClaimId` | `bigint NOT NULL REFERENCES ins.Claim(ClaimId)` |
| `ActorUserId` | `bigint NULL REFERENCES ins.AppUser(UserId)` |
| `EventType` | `varchar(50) NOT NULL` |
| `FromStatus` | `varchar(30) NULL` |
| `ToStatus` | `varchar(30) NULL` |
| `ReferenceType` | `varchar(50) NULL` |
| `ReferenceId` | `bigint NULL` |
| `DetailsJson` | `nvarchar(max) NULL` |
| `OccurredAt` | `datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()` |

Ràng buộc bảng:

```sql
CHECK (DetailsJson IS NULL OR ISJSON(DetailsJson)=1)
```

## NotificationOutbox

Thông báo khách hàng và hàng đợi gửi lại khi gửi lỗi; không để lộ cảnh báo nội bộ cho khách hàng.

| Cột | Kiểu và ràng buộc |
|---|---|
| `NotificationId` | `bigint IDENTITY(1,1) NOT NULL PRIMARY KEY` |
| `ClaimId` | `bigint NOT NULL REFERENCES ins.Claim(ClaimId)` |
| `RecipientUserId` | `bigint NOT NULL REFERENCES ins.AppUser(UserId)` |
| `EventKey` | `varchar(120) NOT NULL` |
| `ChannelCode` | `varchar(10) NOT NULL` |
| `Title` | `nvarchar(200) NOT NULL` |
| `Body` | `nvarchar(2000) NOT NULL` |
| `DeliveryStatus` | `varchar(15) NOT NULL DEFAULT 'PENDING'` |
| `AttemptCount` | `int NOT NULL DEFAULT 0` |
| `CreatedAt` | `datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()` |
| `SentAt` | `datetime2(3) NULL` |
| `ReadAt` | `datetime2(3) NULL` |
| `LastError` | `nvarchar(1000) NULL` |

Ràng buộc bảng:

```sql
UNIQUE (EventKey, ChannelCode, RecipientUserId), CHECK (ChannelCode IN ('PORTAL','SMS','EMAIL')), CHECK (DeliveryStatus IN ('PENDING','SENT','FAILED')), CHECK (AttemptCount >= 0)
```
