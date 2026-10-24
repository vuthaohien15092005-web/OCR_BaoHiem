'use strict';
const {query}=require('./db');
const keys=['SellerTaxCode','TemplateNumber','Series','InvoiceNumber'];
const normalize=v=>String(v??'').normalize('NFC').trim().toUpperCase();
async function verify(invoice){
 if(!invoice||typeof invoice!=='object'||Array.isArray(invoice))require('./claims').fail('Thông tin hóa đơn phải là một đối tượng JSON.');
 const key=Object.fromEntries(keys.map(k=>[k,normalize(invoice[k])]));
 if(keys.some(k=>!key[k]||key[k].length>60))return {source:'MOCK',status:'UNKNOWN',message:'Thiếu hoặc chưa đọc được đủ bốn khóa hóa đơn.',key};
 const [rows]=await query('SELECT StatusCode,Description FROM ins.MockTaxInvoice WHERE SellerTaxCode=@SellerTaxCode AND TemplateNumber=@TemplateNumber AND Series=@Series AND InvoiceNumber=@InvoiceNumber',key);
 const status=rows[0]?.StatusCode||'UNKNOWN';
 const labels={VALID:'Hóa đơn hợp lệ trong dữ liệu mô phỏng.',CANCELLED:'Hóa đơn đã hủy trong dữ liệu mô phỏng.',REPLACED:'Hóa đơn bị thay thế trong dữ liệu mô phỏng.',NOT_FOUND:'Ca thử mô phỏng hóa đơn không tồn tại.',ERROR:'Ca thử mô phỏng lỗi dịch vụ; chưa xác minh được.',UNKNOWN:'Chưa có dữ liệu mô phỏng cho hóa đơn này.'};
 return {source:'MOCK',status,message:labels[status],key};
}
module.exports={verify,keys,normalize};
