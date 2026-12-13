// Registers the demo invoices in the mock tax table. Run once after `node backend/setup.js`: node demo-files/seed-demo.js
const {query}=require('../backend/db');
const rows=[...Array(10)].map((_,i)=>['000200'+String(i+1).padStart(2,'0'),'VALID']).concat([['00020011','CANCELLED'],['00020012','NOT_FOUND']]);
(async()=>{
 for(const [n,s] of rows)await query(`IF NOT EXISTS(SELECT 1 FROM ins.MockTaxInvoice WHERE SellerTaxCode='MST-DEMO-001' AND TemplateNumber='DEMO-01' AND Series='DEMO/26E' AND InvoiceNumber=@n)
  INSERT ins.MockTaxInvoice VALUES('MST-DEMO-001','DEMO-01','DEMO/26E',@n,@s,N'Hóa đơn giả lập cho demo.')
  ELSE UPDATE ins.MockTaxInvoice SET StatusCode=@s WHERE SellerTaxCode='MST-DEMO-001' AND TemplateNumber='DEMO-01' AND Series='DEMO/26E' AND InvoiceNumber=@n`,{n,s});
 console.log('Demo invoices ready: '+rows.length);
})().catch(e=>{console.error(e.message);process.exitCode=1;});
