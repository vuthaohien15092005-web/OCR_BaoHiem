'use strict';
const {spawn}=require('node:child_process');
const os=require('node:os'),path=require('node:path'),fs=require('node:fs/promises'),crypto=require('node:crypto');
const {query}=require('./db');
const {fail}=require('./claims');
const {activeFile}=require('./active-files');
const root=path.join(__dirname,'..'),uploads=path.join(root,'data/uploads');
const python=process.env.OCR_PYTHON||path.join(root,'.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
const lease=crypto.randomUUID();
const workerCount=Math.max(1,Math.min(8,Number(process.env.OCR_WORKERS)||Math.min(4,Math.max(2,Math.floor((os.cpus().length||4)/4)))));
const maxJobs=Math.max(1,Math.min(workerCount,Number(process.env.OCR_CONCURRENCY)||2));
const workers=[],queue=[];
let activeJobs=0,stopped=true,available=false,healthError='',aiInfo=null,timer,scanTimer,nextReqId=1;
let queueStats={queued:0,running:0,oldestRequestedAt:null};
async function refreshQueueStats(){
 const [rows]=await query(`SELECT
  SUM(CASE WHEN StatusCode='QUEUED' THEN 1 ELSE 0 END) queued,
  SUM(CASE WHEN StatusCode='RUNNING' THEN 1 ELSE 0 END) running,
  MIN(RequestedAt) oldestRequestedAt
 FROM ins.OcrJob WHERE StatusCode IN('QUEUED','RUNNING')`);
 const r=rows[0]||{};
 queueStats={
  queued:Number(r.queued)||0,
  running:Number(r.running)||0,
  oldestRequestedAt:r.oldestRequestedAt?new Date(r.oldestRequestedAt).getTime():null
 };
}
function runPythonOnce(input,timeout=180000){
 return new Promise((resolve,reject)=>{
  const proc=spawn(python,[path.join(root,'ocr/worker.py')],{cwd:root,windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8',OMP_THREAD_LIMIT:'2'},stdio:['pipe','pipe','pipe']});
  let output='',settled=false;
  const finish=(err,data)=>{if(settled)return;settled=true;clearTimeout(deadline);err?reject(err):resolve(data);};
  const deadline=setTimeout(()=>{proc.kill();finish(Error('OCR vượt thời gian cho phép. Hãy gửi ảnh rõ nét hoặc tách PDF.'));},timeout);
  proc.stdout.setEncoding('utf8');proc.stderr.setEncoding('utf8');
  proc.stdout.on('data',v=>{output+=v;if(output.length>24*1024*1024){proc.kill();finish(Error('Kết quả OCR vượt giới hạn. Vui lòng tách chứng từ.'));}});
  proc.stderr.resume();
  proc.on('error',()=>finish(Error('Chưa cấu hình môi trường Python OCR.')));
  proc.on('close',code=>{try{const result=JSON.parse(output);if(code||result.error)return finish(Error(result.error||'Không đọc được chứng từ.'));finish(null,result);}catch{finish(Error('Không khởi chạy được OCR hoặc tệp không hợp lệ.'));}});
  proc.stdin.on('error',()=>{});proc.stdin.end(JSON.stringify(input));
 });
}
function killWorker(w,err){
 if(w.dead)return;w.dead=true;
 const idx=workers.indexOf(w);if(idx>=0)workers.splice(idx,1);
 try{w.proc.kill();}catch{}
 if(w.current){const task=w.current;w.current=null;clearTimeout(task.deadline);task.reject(err||Error('Tiến trình OCR đã dừng đột ngột.'));}
 drainQueue();
}
function spawnWorker(){
 const proc=spawn(python,[path.join(root,'ocr/worker.py'),'--daemon'],{cwd:root,windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8',OMP_THREAD_LIMIT:'2'},stdio:['pipe','pipe','pipe']});
 const w={proc,buf:'',current:null,dead:false};
 workers.push(w);
 proc.stdout.setEncoding('utf8');proc.stderr.setEncoding('utf8');proc.stderr.resume();
 proc.stdin.on('error',()=>killWorker(w,Error('Không gửi được yêu cầu tới tiến trình OCR.')));
 proc.stdout.on('data',chunk=>{
  w.buf+=chunk;
  if(w.buf.length>24*1024*1024)return killWorker(w,Error('Kết quả OCR vượt giới hạn. Vui lòng tách chứng từ.'));
  let nl;
  while((nl=w.buf.indexOf('\n'))!==-1){
   const line=w.buf.slice(0,nl).trim();w.buf=w.buf.slice(nl+1);
   if(!line||!w.current)continue;
   const task=w.current;w.current=null;clearTimeout(task.deadline);
   try{
    const reply=JSON.parse(line);
    if(reply.error)task.reject(Error(reply.error));
    else task.resolve(reply.result);
   }catch{
    killWorker(w,Error('Không khởi chạy được OCR hoặc tệp không hợp lệ.'));
    task.reject(Error('Không khởi chạy được OCR hoặc tệp không hợp lệ.'));
    return;
   }
   drainQueue();
  }
 });
 proc.on('error',()=>killWorker(w,Error('Chưa cấu hình môi trường Python OCR.')));
 proc.on('close',()=>killWorker(w,Error('Không khởi chạy được OCR hoặc tệp không hợp lệ.')));
 return w;
}
function drainQueue(){
 while(queue.length){
  let w=workers.find(x=>!x.dead&&!x.current);
  if(!w){
   if(stopped||workers.length>=workerCount)return;
   w=spawnWorker();
  }
  const task=queue.shift();
  w.current=task;
  task.deadline=setTimeout(()=>killWorker(w,Error('OCR vượt thời gian cho phép. Hãy gửi ảnh rõ nét hoặc tách PDF.')),task.timeout);
  try{w.proc.stdin.write(JSON.stringify({...task.input,_id:nextReqId++})+'\n');}
  catch{killWorker(w,Error('Không gửi được yêu cầu tới tiến trình OCR.'));}
 }
}
function runPython(input,timeout=180000,priority=false){
 if(stopped)return runPythonOnce(input,timeout);
 return new Promise((resolve,reject)=>{
  const task={input,timeout,resolve,reject,deadline:null};
  if(priority)queue.unshift(task);else queue.push(task);
  drainQueue();
 });
}
process.once('exit',()=>{for(const w of workers.slice())try{w.proc.kill();}catch{}});
async function preview(input){const r=await runPython({op:'preview',path:input},30000,true);return Buffer.from(r.jpeg,'base64');}
function health(){
 const oldestJobAgeSeconds=queueStats.oldestRequestedAt!=null?Math.max(0,Math.floor((Date.now()-queueStats.oldestRequestedAt)/1000)):null;
 return {available,engine:'Tesseract 5 / vie+eng'+(aiInfo&&aiInfo.enabled?' + VietOCR ('+aiInfo.model+')':''),ai:aiInfo,local:true,auto:process.env.OCR_AUTO!=='false',workers:workerCount,activeJobs,pendingTasks:queue.length,queueDepth:queueStats.queued+queueStats.running,queuedJobs:queueStats.queued,runningJobs:queueStats.running,oldestJobAgeSeconds,message:healthError||null};
}
async function enqueue(number,user=null,force=false){
 if(user&&!['STAFF','ASSESSOR','ADMIN'].includes(user.role))fail('Chỉ nhân viên thẩm định được chạy OCR.',403);
 if(!available)fail('OCR chưa sẵn sàng. Kiểm tra môi trường Python và bộ ngôn ngữ trên máy chủ.',503);
 let sets;
 try{sets=await query(`SET XACT_ABORT ON; BEGIN TRANSACTION;
 DECLARE @cid bigint,@sid bigint,@ver int,@job uniqueidentifier;
 SELECT @cid=ClaimId,@ver=CurrentDataVersion FROM ins.Claim WITH(UPDLOCK,HOLDLOCK)
 WHERE ClaimNumber=@number AND WorkflowStatus IN('SUBMITTED','PROCESSING','MANUAL_REVIEW');
 IF @cid IS NULL THROW 52201,'Claim not eligible for OCR',1;
 SELECT TOP(1) @sid=SubmissionId FROM ins.ClaimSubmission WHERE ClaimId=@cid ORDER BY SubmissionNo DESC;
 SELECT @job=JobId FROM ins.OcrJob WITH(UPDLOCK,HOLDLOCK) WHERE SubmissionId=@sid;
 DECLARE @count int=(SELECT COUNT(*) FROM ins.SubmissionDocument sd JOIN ins.DocumentFile f ON f.DocumentFileId=sd.DocumentFileId
  WHERE sd.SubmissionId=@sid AND ${activeFile('f','@sid')});
 IF @job IS NULL BEGIN
  SET @job=NEWID();
  INSERT ins.OcrJob(JobId,ClaimId,SubmissionId,DataVersion,RequestedBy,FileCount)
  VALUES(@job,@cid,@sid,@ver,@uid,@count);
 END ELSE IF @force=1 AND EXISTS(SELECT 1 FROM ins.OcrJob WHERE JobId=@job AND StatusCode NOT IN('QUEUED','RUNNING'))
  UPDATE ins.OcrJob SET StatusCode='QUEUED',ProcessedFiles=0,FileCount=@count,RequestedBy=@uid,RequestedAt=SYSUTCDATETIME(),StartedAt=NULL,CompletedAt=NULL,ErrorMessage=NULL,LeaseOwner=NULL,LeaseUntil=NULL WHERE JobId=@job;
 IF EXISTS(SELECT 1 FROM ins.OcrJob WHERE JobId=@job AND StatusCode='QUEUED')
  UPDATE ins.Claim SET WorkflowStatus='PROCESSING',UpdatedAt=SYSUTCDATETIME() WHERE ClaimId=@cid;
 SELECT JobId,StatusCode,FileCount,ProcessedFiles,AttemptCount FROM ins.OcrJob WHERE JobId=@job;
 COMMIT;`,{number,uid:user?.id||null,force:force?1:0});}
 catch(e){if(/Claim not eligible/.test(e.message))fail('Hồ sơ đang chờ bổ sung, đã hoàn tất hoặc không còn tồn tại. Hãy tải lại dữ liệu.',409);throw e;}
 refreshQueueStats().catch(()=>{});
 setImmediate(tick);return sets[0][0];
}
async function autoQueue(){
 if(stopped||!available||process.env.OCR_AUTO==='false')return;
 const [rows]=await query(`SELECT c.ClaimNumber FROM ins.Claim c
 CROSS APPLY(SELECT TOP(1) SubmissionId FROM ins.ClaimSubmission WHERE ClaimId=c.ClaimId ORDER BY SubmissionNo DESC)s
 WHERE c.WorkflowStatus IN('SUBMITTED','PROCESSING') AND NOT EXISTS(SELECT 1 FROM ins.OcrJob j WHERE j.SubmissionId=s.SubmissionId)`);
 for(const row of rows)await enqueue(row.ClaimNumber).catch(e=>console.error('OCR enqueue:',e.message));
}
async function saveResult(runId,result){
 const occurrence={};
 const fields=result.fields.map(f=>({...f,occurrence:(occurrence[f.code]=(occurrence[f.code]||0)+1),boxJson:f.box?JSON.stringify(f.box):null}));
 await query(`SET XACT_ABORT ON;BEGIN TRANSACTION;
 UPDATE ins.ExtractionRun SET EngineType=@engine,EngineVersion=@version,TemplateVersion=@template,StatusCode='SUCCEEDED',
 ConfidenceScore=@confidence,RawText=@text,RawResultJson=@raw,CompletedAt=SYSUTCDATETIME(),ErrorMessage=NULL WHERE ExtractionRunId=@run;
 INSERT ins.ExtractedField(ExtractionRunId,FieldCode,OccurrenceNo,PageNumber,RawValue,NormalizedValue,ConfidenceScore,ValueStatus,BoundingBoxJson)
 SELECT @run,code,occurrence,page,raw,value,confidence,status,boxJson FROM OPENJSON(@fields)
 WITH(code varchar(60),occurrence int,page int,raw nvarchar(2000),value nvarchar(2000),confidence decimal(5,2),status varchar(15),boxJson nvarchar(1000));
 INSERT ins.ExtractedLineItem(ExtractionRunId,[LineNo],Description,Quantity,UnitPrice,LineAmount,SourceJson)
 SELECT @run,ROW_NUMBER() OVER(ORDER BY (SELECT NULL)),description,quantity,unitPrice,amount,source FROM OPENJSON(@items)
 WITH(description nvarchar(1000),quantity decimal(18,4),unitPrice decimal(19,2),amount decimal(19,2),source nvarchar(max) '$' AS JSON);
 COMMIT;`,{run:runId,engine:result.engine,version:result.engineVersion.slice(0,100),template:result.templateVersion,confidence:result.confidence,
 text:result.text,raw:JSON.stringify(result),fields:JSON.stringify(fields),items:JSON.stringify(result.lineItems)});
}
async function processJob(job){
 const [files]=await query(`SELECT f.DocumentFileId,f.StorageKey,f.DocumentTypeCode,f.MimeType,CONVERT(varchar(64),f.Sha256,2) Sha256
 FROM ins.SubmissionDocument sd JOIN ins.DocumentFile f ON f.DocumentFileId=sd.DocumentFileId WHERE sd.SubmissionId=@sid AND ${activeFile('f','@sid')} ORDER BY f.DocumentFileId`,{sid:job.SubmissionId});
 let succeeded=0,failed=0,processed=0;
 await Promise.all(files.map(async file=>{
  const [runs]=await query(`INSERT ins.ExtractionRun(ClaimId,DocumentFileId,EngineType,EngineVersion,StatusCode,OcrJobId)
   OUTPUT inserted.ExtractionRunId VALUES(@cid,@file,'TESSERACT','claimdesk-phone-ocr-1.2','RUNNING',@job);`,{cid:job.ClaimId,file:file.DocumentFileId,job:job.JobId});
  const runId=runs[0].ExtractionRunId;
  try{
   if(!/^[a-f0-9-]{36}\.(png|jpe?g|pdf|xml|heic|heif)$/i.test(file.StorageKey))throw Error('Đường dẫn chứng từ chưa hợp lệ cho OCR.');
   const input=path.join(uploads,file.StorageKey),bytes=await fs.readFile(input);
   if(crypto.createHash('sha256').update(bytes).digest('hex')!==file.Sha256.toLowerCase())throw Error('Tệp đã thay đổi so với lúc tải lên. Vui lòng kiểm tra chứng từ gốc.');
   const result=await runPython({path:input,category:file.DocumentTypeCode,maxPages:10});
   if(result.warnings.includes('TOO_LITTLE_TEXT'))throw Error('Không đọc được đủ chữ. Vui lòng chụp rõ nội dung hoặc gửi lại bản gốc.');
   await saveResult(runId,result);succeeded++;
  }catch(e){
   failed++;
   const databaseError=/ExecuteReader|SQL request|SQL connection/.test(e.message);
   if(databaseError)console.error('OCR persistence error:',e.message);
   const message=databaseError?'Không lưu được kết quả OCR vào CSDL. Vui lòng liên hệ quản trị hoặc thử đọc lại.':String(e.message).replaceAll(root,'[project]').slice(0,1000);
   await query(`UPDATE ins.ExtractionRun SET StatusCode='FAILED',ErrorMessage=@message,CompletedAt=SYSUTCDATETIME() WHERE ExtractionRunId=@run`,{run:runId,message});
  }
  const done=++processed;
  await query(`UPDATE ins.OcrJob SET ProcessedFiles=CASE WHEN ProcessedFiles<@processed THEN @processed ELSE ProcessedFiles END,LeaseUntil=DATEADD(minute,3,SYSUTCDATETIME()) WHERE JobId=@job AND LeaseOwner=@owner`,{processed:done,job:job.JobId,owner:lease});
 }));
 try{
  const [[current]]=await query('SELECT ClaimNumber,CurrentDataVersion FROM ins.Claim WHERE ClaimId=@cid',{cid:job.ClaimId});
  if(current.CurrentDataVersion===job.DataVersion)await require('./rules').evaluate(current.ClaimNumber,null,{expectedVersion:job.DataVersion});
 }catch(e){
  console.error('Rules evaluation:',e.message);
  await query(`INSERT ins.ClaimEvent(ClaimId,EventType,DetailsJson) VALUES(@cid,'RULES_FAILED',N'{"message":"Đối chiếu chưa hoàn tất; dùng nút Đối chiếu quy tắc để thử lại."}')`,{cid:job.ClaimId});
 }
 const status=succeeded?(failed?'PARTIAL':'SUCCEEDED'):'FAILED';
 await query(`SET XACT_ABORT ON;BEGIN TRANSACTION;
 DECLARE @current int=(SELECT CurrentDataVersion FROM ins.Claim WITH(UPDLOCK,HOLDLOCK) WHERE ClaimId=@cid),@old varchar(30);
 SELECT @old=WorkflowStatus FROM ins.Claim WHERE ClaimId=@cid;
 UPDATE ins.OcrJob SET StatusCode=CASE WHEN @current<>@ver THEN 'OBSOLETE' ELSE @status END,CompletedAt=SYSUTCDATETIME(),LeaseUntil=NULL,
 ErrorMessage=CASE WHEN @failed>0 THEN N'Một số chứng từ chưa đọc được. Nhân viên cần kiểm tra tệp và yêu cầu bổ sung nếu cần.' ELSE NULL END
 WHERE JobId=@job AND LeaseOwner=@owner;
 IF @current=@ver
  UPDATE ins.Claim SET WorkflowStatus=CASE WHEN WorkflowStatus IN('SUBMITTED','PROCESSING') THEN 'MANUAL_REVIEW' ELSE WorkflowStatus END,
  UpdatedAt=SYSUTCDATETIME() WHERE ClaimId=@cid;
 INSERT ins.ClaimEvent(ClaimId,ActorUserId,EventType,FromStatus,ToStatus,ReferenceType,DetailsJson)
 VALUES(@cid,@actor,'OCR_COMPLETED',@old,CASE WHEN @current=@ver AND @old IN('SUBMITTED','PROCESSING') THEN 'MANUAL_REVIEW' ELSE @old END,'OcrJob',@details);
 COMMIT;`,{cid:job.ClaimId,ver:job.DataVersion,status,failed,job:job.JobId,owner:lease,actor:job.RequestedBy,
 details:JSON.stringify({jobId:job.JobId,submissionId:job.SubmissionId,dataVersion:job.DataVersion,succeeded,failed,automatedRulesExecuted:false})});

}
async function tick(){
 if(stopped||!available||activeJobs>=maxJobs)return;
 activeJobs++;let job;
 try{
  const [jobs]=await query(`;WITH nextJob AS(SELECT TOP(1) * FROM ins.OcrJob WITH(UPDLOCK,READPAST,ROWLOCK)
  WHERE StatusCode='QUEUED' OR (StatusCode='RUNNING' AND LeaseUntil<SYSUTCDATETIME()) ORDER BY RequestedAt)
  UPDATE nextJob SET StatusCode='RUNNING',AttemptCount=AttemptCount+1,StartedAt=SYSUTCDATETIME(),LeaseOwner=@owner,LeaseUntil=DATEADD(minute,3,SYSUTCDATETIME()),ProcessedFiles=0
  OUTPUT inserted.*;`,{owner:lease});
  if(!jobs.length)return;job=jobs[0];
  refreshQueueStats().catch(()=>{});
  if(activeJobs<maxJobs)setImmediate(tick);
  await query(`UPDATE ins.ExtractionRun SET StatusCode='FAILED',ErrorMessage=N'Đã khôi phục tác vụ sau khi worker gián đoạn.',CompletedAt=SYSUTCDATETIME() WHERE OcrJobId=@job AND StatusCode='RUNNING'`,{job:job.JobId});
  await processJob(job);
 }catch(e){
  console.error('OCR worker:',e.message);
  if(job)await query(`UPDATE ins.OcrJob SET StatusCode='FAILED',ErrorMessage=N'Lỗi tác vụ OCR. Có thể đọc lại từ màn nhân viên.',CompletedAt=SYSUTCDATETIME(),LeaseUntil=NULL WHERE JobId=@job AND LeaseOwner=@owner`,{job:job.JobId,owner:lease}).catch(()=>{});
 }finally{
  activeJobs--;
  if(job)refreshQueueStats().catch(()=>{});
  if(job&&!stopped&&available)setImmediate(tick);
 }
}
async function start(){
 stopped=false;
 try{
  await query(`UPDATE ins.OcrJob SET StatusCode='QUEUED',LeaseOwner=NULL,LeaseUntil=NULL,ProcessedFiles=0
   WHERE StatusCode='RUNNING' AND (LeaseOwner IS NULL OR LeaseOwner<>@owner);
   UPDATE ins.ExtractionRun SET StatusCode='FAILED',ErrorMessage=N'Đã khôi phục tác vụ sau khi máy chủ khởi động lại.',CompletedAt=SYSUTCDATETIME()
   WHERE StatusCode='RUNNING';`,{owner:lease});
  const info=await runPython({op:'health',preload:true},60000,true);available=info.modelsReady;aiInfo=info.ai||null;
  if(!available)throw Error('Thiếu bộ ngôn ngữ OCR.');
  await autoQueue();await refreshQueueStats();tick();
  timer=setInterval(tick,2000);timer.unref();
  scanTimer=setInterval(()=>autoQueue().then(refreshQueueStats).catch(e=>console.error('OCR scan:',e.message)),15000);scanTimer.unref();
  console.log(`Offline OCR ready: Vietnamese + English, ${workerCount} persistent workers, phone photo preprocessing.`);
 }catch(e){available=false;healthError=e.message;console.error('OCR unavailable:',e.message);}
}
function stop(){
 stopped=true;clearInterval(timer);clearInterval(scanTimer);
 while(queue.length)queue.shift().reject(Error('OCR worker đã dừng.'));
 for(const w of workers.slice())killWorker(w,Error('OCR worker đã dừng.'));
}
module.exports={start,stop,enqueue,health,preview,runPython};
