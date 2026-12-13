'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {query}=require('./db');
const base='http://127.0.0.1:'+(process.env.PORT||4173),origin={Origin:base};
const uploads=[],numbers=[],cookies=[];let count=0,staffCookie,customer;
const check=(value,label)=>{assert.ok(value,label);count++;};
async function post(url,data,cookie){const r=await fetch(base+url,{method:'POST',headers:{...origin,'Content-Type':'application/json',Cookie:cookie||''},body:JSON.stringify(data)});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
async function get(url,cookie){const r=await fetch(base+url,{headers:{Cookie:cookie}});return {status:r.status,body:await r.json()};}
async function login(username){
 const lines=(await fs.readFile(path.join(__dirname,'../.local-accounts.txt'),'utf8')).split(/\r?\n/);
 const password=lines.find(v=>v.startsWith(username+' : ')).split(' : ')[1];
 const r=await post('/api/login',{username,password});check(r.status===200,'login '+username);cookies.push(r.cookie);return r.cookie;
}
async function upload(name,category,cookie){
 const relative=name.startsWith('02_')||name.startsWith('03_')?'test-data/chung-tu-ngoai-tru/':'test-results/ocr-phone/';
 const buffer=await fs.readFile(path.join(__dirname,'..',relative,name));
 const res=await fetch(base+'/api/uploads?category='+category,{method:'POST',headers:{...origin,Cookie:cookie,'X-File-Name':encodeURIComponent(name),'Content-Type':'application/octet-stream'},body:buffer});
 const meta=await res.json();check(res.status===201,'upload '+name+': '+JSON.stringify(meta));uploads.push(meta);return meta;
}
async function makeClaim(files){
 const form={policy:'HD-DEMO-001',member:'MB-DEMO-001-SELF',treatment:'OUTPATIENT',visitDate:'2026-10-15',hospital:'CƠ SỞ KIỂM THỬ OCR',province:'Hà Nội',
 diagnosis:'Lời khai thử nghiệm KHÔNG được dùng làm kết quả nhận dạng',payee:'Nguyễn Văn An',bank:'Ngân hàng mô phỏng',bankAccount:'001234567890'};
 const r=await post('/api/claims',{form,fileIds:files.map(f=>f.id),requestId:crypto.randomUUID()},customer);
 check(r.status===201,'create OCR fixture: '+JSON.stringify(r.body));numbers.push(r.body.claim.id);return r.body.claim.id;
}
async function waitFor(number){
 const deadline=Date.now()+240000;
 while(Date.now()<deadline){
  const r=await get('/api/staff/claims/'+number,staffCookie);
  if(r.body.ocrJob&&!['QUEUED','RUNNING'].includes(r.body.ocrJob.StatusCode))return r.body;
  await new Promise(resolve=>setTimeout(resolve,2000));
 }
 throw Error('OCR job did not finish in time');
}
async function run(){
 customer=await login('demo.customer.a');staffCookie=await login('demo.staff');const other=await login('demo.customer.b');
 let r=await get('/api/ocr/health',customer);check(r.status===403,'customer cannot inspect worker configuration');
 r=await get('/api/ocr/health',staffCookie);check(r.body.available&&r.body.local,'offline OCR is ready');
 const invoice=await upload('invoice-perspective-lowlight.jpg','INVOICE',customer);
 const heic=await upload('invoice-iphone.heic','INVOICE',customer);
 const pdf=await upload('invoice-text.pdf','INVOICE',customer);
 const xml=await upload('invoice.xml','INVOICE',customer);
 const cost=await upload('02_bang-ke.png','COST_STATEMENT',customer);
 const prescription=await upload('03_don-thuoc.png','PRESCRIPTION',customer);
 let response=await fetch(base+'/api/files/'+heic.id+'?preview=1',{headers:{Cookie:customer}});
 check(response.status===200&&response.headers.get('content-type')==='image/jpeg','HEIC preview converted to JPEG');
 const jpeg=Buffer.from(await response.arrayBuffer());check(jpeg[0]===255&&jpeg[1]===216,'preview JPEG bytes valid');
 response=await fetch(base+'/api/files/'+heic.id+'?download=1',{headers:{Cookie:customer}});
 check(response.headers.get('content-type')==='image/heic'&&response.headers.get('content-disposition').startsWith('attachment'),'HEIC original download preserved');
 response=await fetch(base+'/api/files/'+heic.id+'?preview=1',{headers:{Cookie:other}});check(response.status===404,'HEIC preview ownership protected');
 const number=await makeClaim([invoice,heic,pdf,xml,cost,prescription]);
 r=await post('/api/staff/claims/'+number+'/ocr',{},customer);check(r.status===403,'customer cannot trigger staff OCR');
 const first=await post('/api/staff/claims/'+number+'/ocr',{},staffCookie);check(first.status===202,'queue accepted');
 r=await post('/api/staff/claims/'+number+'/ocr',{},staffCookie);check(r.status===202&&r.body.job.JobId===first.body.job.JobId,'queue retry does not duplicate jobs');
 const result=await waitFor(number);
 check(result.ocrJob.StatusCode==='SUCCEEDED'&&result.ocrJob.ProcessedFiles===6,'six files persisted successfully: '+JSON.stringify(result.extractionRuns));
 check(result.extractionRuns.length===6,'per-file extraction history');
 const extracted=(file,code)=>result.extractions.find(f=>f.OriginalFileName===file&&f.FieldCode===code);
 check(extracted(invoice.name,'PATIENT_NAME')?.NormalizedValue==='Nguyễn Văn An','phone patient name');
 check(extracted(invoice.name,'INVOICE_NUMBER')?.NormalizedValue==='00010001','leading zeros preserved');
 check(extracted(invoice.name,'TOTAL_AMOUNT')?.NormalizedValue==='2500000','phone invoice total');
 check(extracted(invoice.name,'INVOICE_DATE')?.NormalizedValue==='2026-10-15','phone invoice date');
 check(extracted(invoice.name,'ICD10_CODE')?.NormalizedValue==='J02.9','phone ICD-10');
 check(extracted(invoice.name,'DIAGNOSIS_TEXT')?.NormalizedValue?.includes('Viêm họng'),'OCR did not copy claim diagnosis');
 check(extracted(heic.name,'INVOICE_NUMBER')?.NormalizedValue==='00010001','HEIC extracted');
 check(result.extractionRuns.some(x=>x.EngineType==='PDF_TEXT'&&x.ConfidenceScore===null),'PDF text read without invented confidence');
 check(result.extractionRuns.some(x=>x.EngineType==='XML_PARSER'&&x.ConfidenceScore===null),'XML parsed without invented confidence');
 check(extracted(cost.name,'TOTAL_AMOUNT')?.NormalizedValue==='2500000','cost statement total');
 check(extracted(prescription.name,'PATIENT_NAME')?.NormalizedValue==='Nguyễn Văn An','prescription name');
 check(result.checks.length===18&&JSON.parse(result.evaluation.InputSnapshotJson).automatedRulesExecuted===true,'OCR completion triggers actual saved rule outcomes');
 const duplicatePaid=result.checks.some(x=>x.RuleCode==='R4_1'&&x.Outcome==='FAIL');
 const expectedStatus=duplicatePaid?'AUTO_REJECTED':'MANUAL_REVIEW';
 const [[state]]=await query('SELECT WorkflowStatus FROM ins.Claim WHERE ClaimNumber=@number',{number});check(state.WorkflowStatus===expectedStatus,'OCR awaits human review, no auto-approval (got '+state.WorkflowStatus+', expected '+expectedStatus+')');
 const [[stored]]=await query('SELECT COUNT(*) cnt FROM ins.ExtractedField f JOIN ins.ExtractionRun e ON e.ExtractionRunId=f.ExtractionRunId JOIN ins.Claim c ON c.ClaimId=e.ClaimId WHERE c.ClaimNumber=@number AND f.BoundingBoxJson IS NOT NULL',{number});
 check(stored.cnt>0,'field bounding boxes persisted');
 const blank=await upload('blank.jpg','INVOICE',customer);
 const c2=await upload('02_bang-ke.png','COST_STATEMENT',customer),p2=await upload('03_don-thuoc.png','PRESCRIPTION',customer);
 const badNumber=await makeClaim([blank,c2,p2]);await post('/api/staff/claims/'+badNumber+'/ocr',{},staffCookie);
 const partial=await waitFor(badNumber);check(partial.ocrJob.StatusCode==='PARTIAL','blank page produces partial failure');
 check(partial.extractionRuns.some(x=>x.OriginalFileName==='blank.jpg'&&x.StatusCode==='FAILED'),'blank page has explicit extraction failure');
 check(!partial.extractions.some(x=>x.OriginalFileName==='blank.jpg'&&x.NormalizedValue),'blank page has no fabricated fields');
 check(partial.checks.some(x=>x.RuleCode==='R4_3_QUALITY'&&x.Outcome==='FAIL'),'unreadable page fails quality rule');
 await fs.mkdir(path.join(__dirname,'../test-results'),{recursive:true});
 await fs.writeFile(path.join(__dirname,'../test-results/ocr-integration-report.json'),JSON.stringify({checks:count,passed:true,positiveJob:result.ocrJob,partialJob:partial.ocrJob},null,2));
 console.log('PASS: '+count+' offline OCR integration checks, including phone/HEIC, SQL, ownership, PDF/XML and unreadable input.');
}
async function cleanup(){
 for(const number of numbers){
  for(let n=0;n<100;n++){const [[s]]=await query("SELECT COUNT(*) cnt FROM ins.OcrJob j JOIN ins.Claim c ON c.ClaimId=j.ClaimId WHERE c.ClaimNumber=@number AND j.StatusCode IN('QUEUED','RUNNING')",{number});if(!s.cnt)break;await new Promise(r=>setTimeout(r,1000));}
  await query(`SET XACT_ABORT ON;BEGIN TRANSACTION;
  DECLARE @id bigint=(SELECT ClaimId FROM ins.Claim WHERE ClaimNumber=@number);
  DELETE ins.ClaimEvent WHERE ClaimId=@id;
 DELETE dm FROM ins.DuplicateMatch dm WHERE dm.InvoiceSnapshotId IN(SELECT InvoiceSnapshotId FROM ins.InvoiceSnapshot WHERE ClaimId=@id) OR dm.MatchedInvoiceSnapshotId IN(SELECT InvoiceSnapshotId FROM ins.InvoiceSnapshot WHERE ClaimId=@id);
 DELETE tv FROM ins.TaxVerification tv JOIN ins.InvoiceSnapshot iv ON iv.InvoiceSnapshotId=tv.InvoiceSnapshotId WHERE iv.ClaimId=@id;
 DELETE ins.InvoiceSnapshot WHERE ClaimId=@id;
 DELETE ins.ComparisonResult WHERE EvaluationRunId IN(SELECT EvaluationRunId FROM ins.EvaluationRun WHERE ClaimId=@id);
 DELETE ins.EvaluationResult WHERE EvaluationRunId IN(SELECT EvaluationRunId FROM ins.EvaluationRun WHERE ClaimId=@id);
 DELETE ins.EvaluationDocument WHERE ClaimId=@id;
 DELETE ins.EvaluationRun WHERE ClaimId=@id;
 DELETE ins.NotificationOutbox WHERE ClaimId=@id;
  DELETE f FROM ins.ExtractedField f JOIN ins.ExtractionRun e ON e.ExtractionRunId=f.ExtractionRunId WHERE e.ClaimId=@id;
  DELETE l FROM ins.ExtractedLineItem l JOIN ins.ExtractionRun e ON e.ExtractionRunId=l.ExtractionRunId WHERE e.ClaimId=@id;
  DELETE ins.ExtractionRun WHERE ClaimId=@id;DELETE ins.OcrJob WHERE ClaimId=@id;
  DELETE ins.SubmissionDocument WHERE ClaimId=@id;
  DELETE ins.PortalUpload WHERE DocumentFileId IN(SELECT DocumentFileId FROM ins.DocumentFile WHERE ClaimId=@id);
  DELETE ins.DocumentFile WHERE ClaimId=@id;DELETE ins.ClaimSubmission WHERE ClaimId=@id;DELETE ins.Claim WHERE ClaimId=@id;COMMIT;`,{number});
 }
 for(const file of uploads){
  await query('DELETE ins.PortalUpload WHERE UploadId=@id AND DocumentFileId IS NULL',{id:file.id});
  await fs.unlink(path.join(__dirname,'../data/uploads',file.id+path.extname(file.name))).catch(()=>{});
 }
 for(const cookie of cookies)await post('/api/logout',{},cookie).catch(()=>{});
}
run().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(cleanup);
