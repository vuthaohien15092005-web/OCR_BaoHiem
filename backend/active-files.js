'use strict';

// A replacement stays in the claim history. It retires that file from its own
// submission onward, even if the customer later removes the replacement.
function activeFile(file,submission){
 return `NOT EXISTS(
  SELECT 1 FROM ins.DocumentFile replacement
  JOIN ins.SubmissionDocument link ON link.DocumentFileId=replacement.DocumentFileId
  JOIN ins.ClaimSubmission sent ON sent.SubmissionId=link.SubmissionId
  JOIN ins.ClaimSubmission currentSubmission ON currentSubmission.SubmissionId=${submission}
  WHERE replacement.ClaimId=${file}.ClaimId AND replacement.ReplacesFileId=${file}.DocumentFileId
   AND sent.SubmissionNo<=currentSubmission.SubmissionNo)`;
}

const effectiveFields=`SELECT e.DocumentFileId,ef.FieldCode,
 CASE WHEN fc.FieldCorrectionId IS NOT NULL THEN fc.NewValue ELSE ef.NormalizedValue END NormalizedValue,
 ef.ValueStatus,fc.FieldCorrectionId,
 CASE WHEN fc.FieldCorrectionId IS NULL THEN (SELECT TOP(1) alternatives FROM OPENJSON(e.RawResultJson,'$.fields')
  WITH(code varchar(60),alternatives nvarchar(max) AS JSON) j WHERE j.code=ef.FieldCode) END Alternatives
 FROM ins.SubmissionDocument sd
 CROSS APPLY(SELECT TOP(1) * FROM ins.ExtractionRun WHERE DocumentFileId=sd.DocumentFileId ORDER BY ExtractionRunId DESC)e
 JOIN ins.ExtractedField ef ON ef.ExtractionRunId=e.ExtractionRunId
 OUTER APPLY(SELECT TOP(1) FieldCorrectionId,NewValue FROM ins.FieldCorrection WHERE ExtractedFieldId=ef.ExtractedFieldId ORDER BY FieldCorrectionId DESC)fc
 WHERE sd.SubmissionId=@sid AND e.StatusCode='SUCCEEDED'`;

module.exports={activeFile,effectiveFields};
