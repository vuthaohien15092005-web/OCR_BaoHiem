'use strict';
const {spawn}=require('node:child_process');
const path=require('node:path');
const readline=require('node:readline');
try{process.loadEnvFile(path.join(__dirname,'../.env'));}catch(e){if(e.code!=='ENOENT')throw e;}
const server=process.env.SQL_SERVER||'.\\SQLEXPRESS';
const database=process.env.SQL_DATABASE||'OCR_BaoHiem';
function connectionString(db=database){
 if(!/^[\w .\\-]+$/.test(server)||!/^[\w-]+$/.test(db))throw Error('Invalid SQL server/database configuration');
 return process.env.SQL_CONNECTION_STRING||`Server=${server};Database=${db};Integrated Security=True;Encrypt=True;TrustServerCertificate=True;Connect Timeout=5;Application Name=OCR_BaoHiem`;
}
function query(sql,parameters={},db){
 return new Promise((resolve,reject)=>{
  const child=spawn('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'sql.ps1')],{windowsHide:true,env:{...process.env,CLAIMDESK_SQL:connectionString(db)},stdio:['pipe','pipe','pipe']});
  let out='',err='';const timer=setTimeout(()=>{child.kill();reject(Error('SQL request timed out'));},40000);
  child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
  child.stdout.on('data',v=>out+=v);child.stderr.on('data',v=>err+=v);
  child.on('error',e=>{clearTimeout(timer);reject(e);});
  child.on('close',code=>{clearTimeout(timer);if(code)return reject(Error(err.trim()||'SQL connection failed'));try{resolve(JSON.parse(out.replace(/^\uFEFF/,'' )).sets);}catch{reject(Error('Invalid SQL response'));}});
  child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify({sql,parameters}));
 });
}
async function transaction(work){
 const child=spawn('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'sql.ps1'),'-Session'],
  {windowsHide:true,env:{...process.env,CLAIMDESK_SQL:connectionString()},stdio:['pipe','pipe','pipe']});
 const output=readline.createInterface({input:child.stdout})[Symbol.asyncIterator]();
 let error='';
 child.stderr.setEncoding('utf8').on('data',chunk=>error+=chunk);
 child.stdin.on('error',()=>{});
 child.on('error',e=>{error=e.message;});
 const closed=new Promise(resolve=>child.on('close',resolve));
 const timer=setTimeout(()=>{error='SQL transaction timed out';child.kill();},45000);
 const run=async(sql,parameters={})=>{
  child.stdin.write(JSON.stringify({sql,parameters})+'\n');
  const reply=await output.next();
  if(reply.done){await closed;throw Error(error.trim()||'SQL connection closed');}
  return JSON.parse(reply.value).sets;
 };
 try{
  await run('SET XACT_ABORT ON; SET TRANSACTION ISOLATION LEVEL SERIALIZABLE; BEGIN TRANSACTION;');
  const result=await work(run);
  await run('COMMIT TRANSACTION;');
  return result;
 }finally{
  child.stdin.end();
  await closed;
  clearTimeout(timer);
 }
}
module.exports={query,transaction,database,server};
