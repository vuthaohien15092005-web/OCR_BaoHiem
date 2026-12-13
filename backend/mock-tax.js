'use strict';
const {query}=require('./db');
const keys=['SellerTaxCode','TemplateNumber','Series','InvoiceNumber'];
const normalize=v=>String(v??'').normalize('NFC').trim().toUpperCase();
async function verify(invoice){
 if(!invoice||typeof invoice!=='object'||Array.isArray(invoice))require('./claims').fail('Thông tin hóa đơn phải là một đối tượng JSON.');
 const key=Object.fromEntries(keys.map(k=>[k,normalize(invoice[k])]));
 if(keys.some(k=>!key[k]||key[k].length>60))return {source:'MOCK',status:'UNKNOWN',message:'Thiếu hoặc chưa đọc được đủ bốn khóa hóa đơn.',key};
 // CK: API thuế mô phỏng trả thêm tổng tiền và tên người bán khi có (bảng MockTaxInvoiceDetail, script 16).
 const [rows]=await query(`IF OBJECT_ID('ins.MockTaxInvoiceDetail') IS NOT NULL
  SELECT t.StatusCode,t.Description,d.TotalAmount,d.SellerName FROM ins.MockTaxInvoice t LEFT JOIN ins.MockTaxInvoiceDetail d
   ON d.SellerTaxCode=t.SellerTaxCode AND d.TemplateNumber=t.TemplateNumber AND d.Series=t.Series AND d.InvoiceNumber=t.InvoiceNumber
  WHERE t.SellerTaxCode=@SellerTaxCode AND t.TemplateNumber=@TemplateNumber AND t.Series=@Series AND t.InvoiceNumber=@InvoiceNumber
 ELSE SELECT StatusCode,Description,NULL TotalAmount,NULL SellerName FROM ins.MockTaxInvoice WHERE SellerTaxCode=@SellerTaxCode AND TemplateNumber=@TemplateNumber AND Series=@Series AND InvoiceNumber=@InvoiceNumber`,key);
 const status=rows[0]?.StatusCode||'UNKNOWN';
 const official=rows[0]?.TotalAmount!=null?{totalAmount:String(Number(rows[0].TotalAmount)),sellerName:rows[0].SellerName||null}:null;
 const labels={VALID:'Hóa đơn hợp lệ trong dữ liệu mô phỏng.',CANCELLED:'Hóa đơn đã hủy trong dữ liệu mô phỏng.',REPLACED:'Hóa đơn bị thay thế trong dữ liệu mô phỏng.',NOT_FOUND:'Ca thử mô phỏng hóa đơn không tồn tại.',ERROR:'Ca thử mô phỏng lỗi dịch vụ; chưa xác minh được.',UNKNOWN:'Chưa có dữ liệu mô phỏng cho hóa đơn này.'};
 return {source:'MOCK',status,message:labels[status],key,official};
}
module.exports={verify,keys,normalize};
