-- CK: API thuế mô phỏng trả thêm tổng tiền và tên người bán để đối chiếu với chứng từ (Rule 4.2).
-- Bảng riêng (không thêm cột vào MockTaxInvoice) để các lệnh INSERT ... VALUES(6 cột) cũ vẫn chạy.
SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('ins.MockTaxInvoiceDetail') IS NULL
CREATE TABLE ins.MockTaxInvoiceDetail(
 SellerTaxCode varchar(30) NOT NULL, TemplateNumber varchar(40) NOT NULL,
 Series varchar(40) NOT NULL, InvoiceNumber varchar(60) NOT NULL,
 TotalAmount decimal(19,2) NOT NULL CHECK(TotalAmount>0),
 SellerName nvarchar(250) NULL,
 PRIMARY KEY(SellerTaxCode,TemplateNumber,Series,InvoiceNumber),
 FOREIGN KEY(SellerTaxCode,TemplateNumber,Series,InvoiceNumber) REFERENCES ins.MockTaxInvoice(SellerTaxCode,TemplateNumber,Series,InvoiceNumber)
);
-- Hóa đơn 00010006: dữ liệu gốc 2.100.000 nhưng ảnh mẫu test-data/qr/hoa-don-qr-lech-tong-tien.png in 2.500.000.
INSERT ins.MockTaxInvoice(SellerTaxCode,TemplateNumber,Series,InvoiceNumber,StatusCode,Description)
SELECT 'MST-DEMO-001','DEMO-01','DEMO/26E','00010006','VALID',N'Dữ liệu giả lập: hóa đơn gốc 2.100.000, dùng để demo chữ in bị sửa.'
WHERE NOT EXISTS(SELECT 1 FROM ins.MockTaxInvoice WHERE SellerTaxCode='MST-DEMO-001' AND TemplateNumber='DEMO-01' AND Series='DEMO/26E' AND InvoiceNumber='00010006');
INSERT ins.MockTaxInvoiceDetail(SellerTaxCode,TemplateNumber,Series,InvoiceNumber,TotalAmount,SellerName)
SELECT t.SellerTaxCode,t.TemplateNumber,t.Series,t.InvoiceNumber,CASE WHEN t.InvoiceNumber='00010006' THEN 2100000 ELSE 2500000 END,N'CƠ SỞ Y TẾ MÔ PHỎNG OCR DEMO'
FROM ins.MockTaxInvoice t
WHERE t.SellerTaxCode='MST-DEMO-001' AND t.TemplateNumber='DEMO-01' AND t.Series='DEMO/26E' AND t.StatusCode='VALID'
 AND NOT EXISTS(SELECT 1 FROM ins.MockTaxInvoiceDetail d WHERE d.SellerTaxCode=t.SellerTaxCode AND d.TemplateNumber=t.TemplateNumber AND d.Series=t.Series AND d.InvoiceNumber=t.InvoiceNumber);
COMMIT;
