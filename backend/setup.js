// Explicit setup command only; server startup never creates or seeds a database.
'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {query,database,server}=require('./db');
const {hashPassword}=require('./auth');
async function main(){
 if(database==='master'||database==='model'||database==='msdb'||database==='tempdb')throw Error('Use a dedicated application database.');
 const [[db]]=await query('SELECT DB_ID(@name) id',{name:database},'master');
 if(!db?.id)await query('CREATE DATABASE ['+database+']',{},'master');
 const [[existing]]=await query("SELECT OBJECT_ID('ins.AppUser') id");
 const upgrades=['03_workflow.sql','09_portal_backend.sql','10_ocr_jobs.sql','11_rules_engine.sql','12_rules_j02.sql','13_split_date_rules.sql','14_document_completeness.sql','15_benefits_tranches.sql'];
 const scripts=existing?.id?upgrades:['01_schema.sql','02_seed.sql','07_seed_contracts.sql',...upgrades];
 for(const name of scripts){
  const source=(await fs.readFile(path.join(__dirname,'../database-design',name),'utf8')).replace(/^\uFEFF/,'');
  for(const batch of source.split(/^\s*GO\s*$/gmi))if(batch.trim())await query(batch);
  console.log('Applied '+name);
 }
 const credentials=[];
 await query(`IF NOT EXISTS(SELECT 1 FROM ins.AppUser WHERE Username='demo.staff') BEGIN
  INSERT ins.Person(FullName,IdentityNumber) VALUES(N'Nhân viên Demo','DEMO-STAFF-001');
  INSERT ins.AppUser(PersonId,Username,RoleCode,IsEnabled) VALUES(SCOPE_IDENTITY(),'demo.staff','STAFF',0);
 END`);
 // Demo only: every demo account gets the same simple password (override with DEMO_PASSWORD).
 const password=process.env.DEMO_PASSWORD||'123456';
 for(const username of ['demo.customer.a','demo.customer.b','demo.staff']){
  const hash=await hashPassword(password);
  await query(`UPDATE ins.AppUser SET PasswordHash=@hash,IsEnabled=1
   WHERE Username=@username AND RoleCode=CASE WHEN @username='demo.staff' THEN 'STAFF' ELSE 'CUSTOMER' END`,{hash,username});
 }
 console.log('Ready: '+server+' / '+database+'. Demo accounts demo.customer.a, demo.customer.b, demo.staff use password '+password+'.');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
