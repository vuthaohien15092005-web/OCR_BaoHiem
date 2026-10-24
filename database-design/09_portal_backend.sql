-- Additive migration for authenticated web portal. Run once; safe to rerun.
-- Customer no longer declares a requested amount: preserve existing values, permit NULL.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('ins.AppUser') IS NULL THROW 51900,'Run 01_schema.sql first.',1;
ALTER TABLE ins.ClaimSubmission ALTER COLUMN ClaimAmount decimal(19,2) NULL;
IF COL_LENGTH('ins.ClaimSubmission','PortalRequestId') IS NULL
 ALTER TABLE ins.ClaimSubmission ADD PortalRequestId uniqueidentifier NULL;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_Submission_PortalRequest' AND object_id=OBJECT_ID('ins.ClaimSubmission'))
 EXEC(N'CREATE UNIQUE INDEX UX_Submission_PortalRequest ON ins.ClaimSubmission(PortalRequestId) WHERE PortalRequestId IS NOT NULL');
IF OBJECT_ID('ins.WebSession') IS NULL
CREATE TABLE ins.WebSession(
 TokenHash char(64) NOT NULL PRIMARY KEY,
 UserId bigint NOT NULL REFERENCES ins.AppUser(UserId),
 CreatedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
 ExpiresAt datetime2(3) NOT NULL
);
IF OBJECT_ID('ins.PortalUpload') IS NULL
CREATE TABLE ins.PortalUpload(
 UploadId uniqueidentifier NOT NULL PRIMARY KEY,
 UserId bigint NOT NULL REFERENCES ins.AppUser(UserId),
 DocumentTypeCode varchar(30) NOT NULL REFERENCES ins.DocumentType(DocumentTypeCode),
 OriginalFileName nvarchar(260) NOT NULL,
 StorageKey varchar(80) NOT NULL UNIQUE,
 MimeType varchar(80) NOT NULL,
 FileSizeBytes bigint NOT NULL CHECK(FileSizeBytes>0 AND FileSizeBytes<=20971520),
 Sha256 binary(32) NOT NULL,
 DocumentFileId bigint NULL REFERENCES ins.DocumentFile(DocumentFileId),
 CreatedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()
);
COMMIT;
