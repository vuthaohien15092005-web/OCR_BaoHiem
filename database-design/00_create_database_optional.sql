-- OPTIONAL: run once in master if you have not created the database in SSMS.
-- Does not replace an existing database. Review the name before running.
USE master;
GO
IF DB_ID(N'OCR_BaoHiem') IS NULL
    EXEC(N'CREATE DATABASE [OCR_BaoHiem];');
GO
-- Select OCR_BaoHiem in SSMS before running 01_schema.sql, 02_seed.sql, 03_workflow.sql.
