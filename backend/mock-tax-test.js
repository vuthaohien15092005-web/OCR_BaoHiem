'use strict';
// Kiểm thử API thuế mô phỏng (CSDL giả lập): trả trạng thái + tổng tiền gốc khi có.
const path=require('node:path');const dbPath=path.join(__dirname,'db.js');
let lastSql='';
require.cache[dbPath]={id:dbPath,filename:dbPath,loaded:true,exports:{query:async(sql,p)=>{lastSql=sql;
 if(p.InvoiceNumber==='00010006')return [[{StatusCode:'VALID',Description:'x',TotalAmount:2100000,SellerName:'CƠ SỞ Y TẾ MÔ PHỎNG OCR DEMO'}]];
 if(p.InvoiceNumber==='00010002')return [[{StatusCode:'CANCELLED',Description:'x',TotalAmount:null,SellerName:null}]];
 return [[]];}}};
const tax=require('./mock-tax');
let pass=0,total=0;const check=(ok,n)=>{total++;if(ok)pass++;else console.log('FAIL '+n);};
(async()=>{
 const key={SellerTaxCode:'mst-demo-001',TemplateNumber:'DEMO-01',Series:'DEMO/26E'};
 let r=await tax.verify({...key,InvoiceNumber:'00010006'});
 check(r.status==='VALID'&&r.official.totalAmount==='2100000'&&r.key.SellerTaxCode==='MST-DEMO-001','hóa đơn hợp lệ trả tổng tiền gốc, khóa chuẩn hóa chữ hoa');
 check(/MockTaxInvoiceDetail/.test(lastSql)&&/IF OBJECT_ID/.test(lastSql),'vẫn chạy khi CSDL chưa có bảng chi tiết (script 16)');
 r=await tax.verify({...key,InvoiceNumber:'00010002'});
 check(r.status==='CANCELLED'&&r.official===null,'hóa đơn đã hủy: không có tổng tiền');
 r=await tax.verify({...key,InvoiceNumber:'99999999'});
 check(r.status==='UNKNOWN','không có dữ liệu: UNKNOWN');
 r=await tax.verify({...key,InvoiceNumber:''});
 check(r.status==='UNKNOWN'&&/bốn khóa/.test(r.message),'thiếu khóa: không gọi tra cứu');
 console.log(`PASS: ${pass}/${total} kiểm thử API thuế mô phỏng`);process.exitCode=pass===total?0:1;
})();
