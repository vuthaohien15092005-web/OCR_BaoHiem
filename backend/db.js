'use strict';
const {spawn}=require('node:child_process');
const path=require('node:path');
try{process.loadEnvFile(path.join(__dirname,'../.env'));}catch(e){if(e.code!=='ENOENT')throw e;}
const server=process.env.SQL_SERVER||'.\\SQLEXPRESS';
const database=process.env.SQL_DATABASE||'OCR_BaoHiem';
function connectionString(db=database){
 if(!/^[\w .\\-]+$/.test(server)||!/^[\w-]+$/.test(db))throw Error('Invalid SQL server/database configuration');
 return process.env.SQL_CONNECTION_STRING||'Server='+server+';Database='+db+';Integrated Security=True;Encrypt=True;TrustServerCertificate=True;Connect Timeout=5;Application Name=ClaimDesk';
}
// Persistent workers reuse SqlClient's connection pool; each request disposes its
// logical connection so session state and unfinished transactions cannot leak.
const pools=new Map(),idleMs=30000,requestMs=40000;
let sequence=0;
function reference(worker,on){
 for(const handle of [worker.child,...worker.child.stdio])handle?.[on?'ref':'unref']?.();
}
function retire(worker,error){
 if(worker.dead)return;
 worker.dead=true;clearTimeout(worker.idle);clearTimeout(worker.timer);
 worker.pool.workers.delete(worker);worker.child.kill();
 const active=worker.active;worker.active=null;
 if(active)active.reject(error||Error('SQL worker stopped'));
 dispatch(worker.pool);
}
function release(worker){
 if(worker.dead)return;
 clearTimeout(worker.timer);worker.active=null;
 dispatch(worker.pool);
 if(!worker.active){
  reference(worker,false);
  worker.idle=setTimeout(()=>retire(worker),idleMs);worker.idle.unref();
 }
}
function createWorker(pool){
 const child=spawn('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'sql.ps1'),'-Worker'],{windowsHide:true,env:{...process.env,CLAIMDESK_SQL:pool.connection},stdio:['pipe','pipe','pipe']});
 const worker={child,pool,active:null,dead:false,buffer:'',error:''};pool.workers.add(worker);
 child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
 child.stderr.on('data',v=>{worker.error=(worker.error+v).slice(-8000);});
 child.stdout.on('data',v=>{
  worker.buffer+=v;let end;
  while(!worker.dead&&(end=worker.buffer.indexOf('\n'))>=0){
   const line=worker.buffer.slice(0,end).replace(/^\uFEFF/,'').trim();worker.buffer=worker.buffer.slice(end+1);
   if(!line)continue;
   let result;try{result=JSON.parse(line);}catch{return retire(worker,Error('Invalid SQL response'));}
   const active=worker.active;
   if(!active||result.id!==active.id)return retire(worker,Error('Invalid SQL response identifier'));
   if(result.error)active.reject(Error(result.error));
   else if(Array.isArray(result.sets))active.resolve(result.sets);
   else return retire(worker,Error('Invalid SQL response'));
   release(worker);
  }
 });
 child.on('error',e=>retire(worker,e));
 child.on('close',()=>retire(worker,Error(worker.error.trim()||'SQL connection failed')));
 child.stdin.on('error',e=>retire(worker,e));
 return worker;
}
function dispatch(pool){
 while(pool.queue.length){
  let worker=[...pool.workers].find(w=>!w.active&&!w.dead);
  if(!worker){if(pool.workers.size>=2)return;worker=createWorker(pool);}
  const task=pool.queue.shift();worker.active=task;clearTimeout(worker.idle);reference(worker,true);
  worker.timer=setTimeout(()=>retire(worker,Error('SQL request timed out')),requestMs);
  // Never retry writes automatically: a disconnected request may have committed.
  worker.child.stdin.write(task.payload+'\n');
 }
}
function query(sql,parameters={},db){
 return new Promise((resolve,reject)=>{
  const connection=connectionString(db),id=++sequence;
  const payload=JSON.stringify({id,sql,parameters});let pool=pools.get(connection);
  if(!pool){pool={connection,workers:new Set(),queue:[]};pools.set(connection,pool);}
  pool.queue.push({id,payload,resolve,reject});dispatch(pool);
 });
}
process.once('exit',()=>{for(const pool of pools.values())for(const worker of pool.workers)worker.child.kill();});
module.exports={query,database,server};
