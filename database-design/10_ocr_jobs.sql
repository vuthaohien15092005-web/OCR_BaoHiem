-- Durable, single-worker OCR queue. Does not change underwriting rules or approve claims.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('ins.OcrJob') IS NULL
CREATE TABLE ins.OcrJob(
 JobId uniqueidentifier NOT NULL PRIMARY KEY,
 ClaimId bigint NOT NULL REFERENCES ins.Claim(ClaimId),
 SubmissionId bigint NOT NULL UNIQUE,
 DataVersion int NOT NULL,
 StatusCode varchar(15) NOT NULL DEFAULT 'QUEUED',
 AttemptCount int NOT NULL DEFAULT 0,
 FileCount smallint NOT NULL DEFAULT 0,
 ProcessedFiles smallint NOT NULL DEFAULT 0,
 RequestedBy bigint NULL REFERENCES ins.AppUser(UserId),
 RequestedAt datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
 StartedAt datetime2(3) NULL,
 CompletedAt datetime2(3) NULL,
 ErrorMessage nvarchar(1000) NULL,
 LeaseOwner uniqueidentifier NULL,
 LeaseUntil datetime2(3) NULL,
 FOREIGN KEY(ClaimId,SubmissionId) REFERENCES ins.ClaimSubmission(ClaimId,SubmissionId),
 CHECK(StatusCode IN('QUEUED','RUNNING','SUCCEEDED','PARTIAL','FAILED','OBSOLETE')),
 CHECK(DataVersion>0 AND AttemptCount>=0 AND ProcessedFiles>=0)
);
IF COL_LENGTH('ins.OcrJob','LeaseOwner') IS NULL ALTER TABLE ins.OcrJob ADD LeaseOwner uniqueidentifier NULL,LeaseUntil datetime2(3) NULL;
IF COL_LENGTH('ins.ExtractionRun','OcrJobId') IS NULL
 ALTER TABLE ins.ExtractionRun ADD OcrJobId uniqueidentifier NULL REFERENCES ins.OcrJob(JobId);
-- Preserve original iPhone HEIC/HEIF files; conversion is only for viewing/recognition.
IF NOT EXISTS(SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID('ins.DocumentFile') AND name='CK_DocumentFile_Mime_OCR')
BEGIN
 DECLARE @constraint sysname,@drop nvarchar(500);
 SELECT @constraint=name FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID('ins.DocumentFile') AND definition LIKE '%MimeType%';
 IF @constraint IS NOT NULL BEGIN
  SET @drop=N'ALTER TABLE ins.DocumentFile DROP CONSTRAINT '+QUOTENAME(@constraint);EXEC(@drop);
 END;
 ALTER TABLE ins.DocumentFile ADD CONSTRAINT CK_DocumentFile_Mime_OCR CHECK(MimeType IN('image/jpeg','image/png','image/heic','image/heif','application/pdf','application/xml','text/xml'));
END;
COMMIT;
