// Explicit setup command only; server startup never creates or seeds a database.
'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const {query,database,server}=require('./db');
const {hashPassword}=require('./auth');
async function main(){
 if(database==='master'||database==='model'||database==='msdb'||database==='tempdb')throw Error('Use a dedicated application database.');
 const [[db]]=await query('SELECT DB_ID(@name) id',{name:database},'master');
 if(!db?.id)await query('CREATE DATABASE ['+database+']',{},'master');
 const [[existing]]=await query("SELECT OBJECT_ID('ins.AppUser') id");
 const scripts=existing?.id?['09_portal_backend.sql','10_ocr_jobs.sql','11_rules_engine.sql','12_rules_j02.sql','13_split_date_rules.sql','14_document_completeness.sql']:['01_schema.sql','02_seed.sql','07_seed_contracts.sql','09_portal_backend.sql','10_ocr_jobs.sql','11_rules_engine.sql','12_rules_j02.sql','13_split_date_rules.sql','14_document_completeness.sql'];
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
 for(const username of ['demo.customer.a','demo.customer.b','demo.staff']){
  const password='Demo!'+crypto.randomBytes(9).toString('base64url');
  const hash=await hashPassword(password);
  const [[row]]=await query(`UPDATE ins.AppUser SET PasswordHash=@hash,IsEnabled=1 OUTPUT inserted.Username
   WHERE Username=@username AND RoleCode=CASE WHEN @username='demo.staff' THEN 'STAFF' ELSE 'CUSTOMER' END AND PasswordHash IS NULL`,{hash,username});
  if(row)credentials.push({username,password});
 }
 if(credentials.length){
  await fs.appendFile(process.env.CREDENTIALS_FILE||path.join(__dirname,'../.local-accounts.txt'),credentials.map(c=>c.username+' : '+c.password).join('\n')+'\n',{encoding:'utf8',mode:0o600});
 }
 console.log('Ready: '+server+' / '+database+'. Initial credentials saved locally in .local-accounts.txt (gitignored). Existing passwords were preserved.');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
