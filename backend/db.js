'use strict';
const {spawn}=require('node:child_process');
const path=require('node:path');
try{process.loadEnvFile(path.join(__dirname,'../.env'));}catch(e){if(e.code!=='ENOENT')throw e;}
const server=process.env.SQL_SERVER||'.\\SQLEXPRESS';
const database=process.env.SQL_DATABASE||'OCR_BaoHiem';
function connectionString(db=database){
 if(!/^[\w .\\-]+$/.test(server)||!/^[\w-]+$/.test(db))throw Error('Invalid SQL server/database configuration');
 return process.env.SQL_CONNECTION_STRING||`Server=${server};Database=${db};Integrated Security=True;Encrypt=True;TrustServerCertificate=True;Connect Timeout=5;Application Name=ClaimDesk`;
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
module.exports={query,database,server};
