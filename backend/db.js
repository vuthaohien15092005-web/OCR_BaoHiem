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
const script=path.join(__dirname,'sql.ps1');
const psArgs=extra=>['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,...extra];
const shell=process.env.CLAIMDESK_SQL_SHELL||'powershell.exe';
const QUERY_TIMEOUT=Number(process.env.SQL_TIMEOUT_MS)||40000;
// Mỗi lần mở powershell.exe mất 0,5–1 giây. Trước đây mỗi truy vấn mở một tiến trình mới nên mỗi
// thao tác trên web chờ 1–2 giây (kiểm tra phiên + truy vấn chính). Nay giữ sẵn vài tiến trình
// thường trú và gửi truy vấn qua từng dòng JSON. SQL_POOL=0 để quay lại cách cũ.
const poolMax=Math.max(1,Math.min(16,Number(process.env.SQL_POOL)||6));
const usePool=process.env.SQL_POOL!=='0';
const workers=new Set(),idle=[],waiting=[];
function setRef(w,on){for(const h of [w.child,w.child.stdout,w.child.stderr,w.child.stdin])h?.[on?'ref':'unref']?.();}
function createWorker(){
 const child=spawn(shell,psArgs(['-Pool']),{windowsHide:true,env:{...process.env,CLAIMDESK_SQL:connectionString()},stdio:['pipe','pipe','pipe']});
 const w={child,task:null,err:''};
 workers.add(w);
 child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
 child.stderr.on('data',c=>{w.err=(w.err+c).slice(-4000);});
 child.stdin.on('error',()=>{});
 readline.createInterface({input:child.stdout}).on('line',line=>{
  const task=w.task;if(!task)return;
  w.task=null;clearTimeout(task.timer);
  let reply;try{reply=JSON.parse(line.replace(/^﻿/,''));}catch{task.reject(Error('Invalid SQL response'));return release(w);}
  if(reply&&reply.error!==undefined)task.reject(Error(String(reply.error).trim()||'SQL request failed'));
  else task.resolve(reply.sets);
  release(w);
 });
 child.on('error',e=>retire(w,e));
 child.on('close',()=>retire(w,Error(w.err.trim()||'SQL connection closed')));
 return w;
}
function retire(w,error){
 if(!workers.has(w))return;
 workers.delete(w);const i=idle.indexOf(w);if(i>=0)idle.splice(i,1);
 if(w.task){clearTimeout(w.task.timer);w.task.reject(error);w.task=null;}
 try{w.child.kill();}catch{}
 if(waiting.length&&workers.size<poolMax)assign(createWorker(),waiting.shift());
}
function assign(w,task){
 w.task=task;setRef(w,true);
 task.timer=setTimeout(()=>{if(w.task===task){w.task=null;task.reject(Error('SQL request timed out'));retire(w,Error('SQL request timed out'));}},QUERY_TIMEOUT);
 w.child.stdin.write(JSON.stringify({sql:task.sql,parameters:task.parameters})+'\n');
}
function release(w){
 if(!workers.has(w))return;
 if(waiting.length)return assign(w,waiting.shift());
 setRef(w,false);idle.push(w);
}
function pooledQuery(sql,parameters){
 return new Promise((resolve,reject)=>{
  const task={sql,parameters,resolve,reject,timer:null};
  const w=idle.pop();
  if(w)return assign(w,task);
  if(workers.size<poolMax)return assign(createWorker(),task);
  waiting.push(task);
 });
}
function singleQuery(sql,parameters,db){
 return new Promise((resolve,reject)=>{
  const child=spawn(shell,psArgs([]),{windowsHide:true,env:{...process.env,CLAIMDESK_SQL:connectionString(db)},stdio:['pipe','pipe','pipe']});
  let out='',err='';const timer=setTimeout(()=>{child.kill();reject(Error('SQL request timed out'));},QUERY_TIMEOUT);
  child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
  child.stdout.on('data',v=>out+=v);child.stderr.on('data',v=>err+=v);
  child.on('error',e=>{clearTimeout(timer);reject(e);});
  child.on('close',code=>{clearTimeout(timer);if(code)return reject(Error(err.trim()||'SQL connection failed'));try{resolve(JSON.parse(out.replace(/^﻿/,'' )).sets);}catch{reject(Error('Invalid SQL response'));}});
  child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify({sql,parameters}));
 });
}
function query(sql,parameters={},db){
 // Truy vấn vào CSDL khác (vd. master khi tạo CSDL) vẫn chạy kiểu cũ.
 if(!usePool||(db&&db!==database))return singleQuery(sql,parameters,db);
 return pooledQuery(sql,parameters);
}
// Mở sẵn 2 tiến trình lúc máy chủ khởi động để thao tác đầu tiên không phải chờ.
function warm(n=2){if(!usePool)return;while(workers.size<Math.min(n,poolMax)){const w=createWorker();setRef(w,false);idle.push(w);}}
function close(){for(const w of [...workers])retire(w,Error('SQL pool closed'));}
async function transaction(work){
 const child=spawn(shell,psArgs(['-Session']),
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
module.exports={query,transaction,warm,close,database,server};
