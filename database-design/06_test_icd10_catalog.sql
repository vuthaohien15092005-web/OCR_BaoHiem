-- Read-only catalogue tests. Requires fresh seed v2 OR completed legacy upgrade.
SET NOCOUNT ON;
DECLARE @Set int=(SELECT RuleSetId FROM ins.RuleSet WHERE VersionCode='PDF_DEMO_ICD10_V2');
IF @Set IS NULL THROW 51600,'ICD10 v2 ruleset not found.',1;
IF (SELECT COUNT(*) FROM ins.RuleDisease WHERE RuleSetId=@Set)<>6 THROW 51601,'Expected exactly six catalogue mappings.',1;
IF EXISTS(SELECT 1 FROM ins.RuleDisease r JOIN ins.DiseaseCode d ON d.DiseaseCode=r.DiseaseCode WHERE r.RuleSetId=@Set AND d.IsDemo<>0)
 THROW 51602,'Real ICD codes must have IsDemo=0.',1;
IF EXISTS(SELECT 1 FROM ins.RuleDisease WHERE RuleSetId=@Set AND DiseaseCode LIKE 'DEMO[_]%')
 THROW 51603,'Legacy synthetic codes must not be used in the new ruleset.',1;
IF (SELECT COUNT(*) FROM ins.RuleDisease WHERE RuleSetId=@Set AND WaitingClass='COMMON' AND IsExcluded=0)<>3
 THROW 51604,'Common group mapping failed.',1;
IF (SELECT COUNT(*) FROM ins.RuleDisease WHERE RuleSetId=@Set AND WaitingClass='SPECIAL' AND IsExcluded=0)<>2
 THROW 51605,'Special group mapping failed.',1;
IF NOT EXISTS(SELECT 1 FROM ins.RuleDisease WHERE RuleSetId=@Set AND DiseaseCode='Z41.1' AND IsExcluded=1)
 THROW 51606,'Exclusion flag missing.',1;
IF EXISTS(SELECT 1 FROM ins.RuleDisease WHERE RuleSetId=@Set AND DiseaseCode='J02')
 THROW 51607,'Parent code must not silently match a more specific catalogue code.',1;
IF EXISTS(SELECT 1 FROM ins.RuleSet WHERE RuleSetId=@Set AND (CommonWaitingDays<>30 OR SpecialWaitingDays<>365))
 THROW 51608,'Unexpected waiting period configuration.',1;

-- Check mapping + inclusive date boundary, independent of the clinical/OCR engine.
DECLARE @Cases TABLE(Code varchar(20),EventDate date,ExpectedWaitingPass bit,ExpectedExcluded bit);
INSERT @Cases VALUES
 ('J00','20260130',0,0),('J00','20260131',1,0),
 ('I10','20261231',0,0),('I10','20270101',1,0),
 ('E11.9','20270101',1,0),('Z41.1','20260201',1,1);
IF EXISTS(SELECT 1 FROM @Cases t JOIN ins.RuleDisease r ON r.RuleSetId=@Set AND r.DiseaseCode=t.Code
 JOIN ins.RuleSet s ON s.RuleSetId=r.RuleSetId
 WHERE t.ExpectedExcluded<>r.IsExcluded OR t.ExpectedWaitingPass<>
 CASE WHEN t.EventDate>=DATEADD(day,CASE r.WaitingClass WHEN 'SPECIAL' THEN s.SpecialWaitingDays ELSE s.CommonWaitingDays END,CONVERT(date,'20260101')) THEN 1 ELSE 0 END)
 THROW 51609,'Waiting date boundary or exclusion configuration failed.',1;
PRINT 'PASS: 10 ICD-10 catalogue checks, including 6 date/exclusion cases. Insurance grouping is demo-only.';
GO
