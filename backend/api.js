'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const auth=require('./auth');
const claims=require('./claims');
const staffApi=require('./staff');
const ocr=require('./ocr');
const {query}=require('./db');
const uploads=path.join(__dirname,'../data/uploads');
const json=(res,status,body)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(body));};
async function body(req,max=128*1024){
 if(Number(req.headers['content-length'])>max)claims.fail('Tệp hoặc yêu cầu vượt giới hạn dung lượng.',413);
 const chunks=[];let size=0;
 for await(const c of req){size+=c.length;if(size>max)claims.fail('Tệp hoặc yêu cầu vượt giới hạn dung lượng.',413);chunks.push(c);}
 return Buffer.concat(chunks);
}
async function jsonBody(req,max){
 if(!String(req.headers['content-type']).startsWith('application/json'))claims.fail('Yêu cầu phải dùng JSON.',415);
 try{return JSON.parse((await body(req,max)).toString('utf8'));}catch(e){if(e.status)throw e;claims.fail('JSON không hợp lệ.');}
}
function mimeFor(buffer,filename,category){
 const ext=path.extname(filename).toLowerCase();
 if(ext==='.png'&&buffer.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))return 'image/png';
 if(['.jpg','.jpeg'].includes(ext)&&buffer[0]===255&&buffer[1]===216&&buffer[2]===255)return 'image/jpeg';
 if(ext==='.pdf'&&buffer.subarray(0,5).toString()==='%PDF-')return 'application/pdf';
 if(['.heic','.heif'].includes(ext)&&buffer.subarray(4,8).toString()==='ftyp'&&/heic|heix|hevc|hevx|mif1|msf1/.test(buffer.subarray(8,40).toString('ascii')))return ext==='.heic'?'image/heic':'image/heif';
 if(ext==='.xml'&&category==='INVOICE'){
  const text=buffer.toString('utf8').replace(/^\uFEFF/,'');
  if(text.trim().startsWith('<')&&!/<!DOCTYPE|<!ENTITY/i.test(text))return 'application/xml';
 }
 claims.fail('Tệp không hợp lệ. Dùng PNG/JPG/HEIC/HEIF/PDF; hóa đơn hỗ trợ thêm XML.');
}
async function handle(req,res,url){
 try{
  if(!['GET','POST','DELETE'].includes(req.method))claims.fail('Phương thức không được hỗ trợ.',405);
  if(req.method!=='GET'){
   const origin=process.env.PUBLIC_ORIGIN||'http://'+req.headers.host;
   if(req.headers.origin!==origin||req.headers['sec-fetch-site']==='cross-site')claims.fail('Nguồn yêu cầu không hợp lệ.',403);
  }
  if(url.pathname==='/api/login'&&req.method==='POST')return json(res,200,{user:await auth.login(req,res,await jsonBody(req))});
  const user=await auth.session(req);
  if(!user)claims.fail('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',401);
  if(url.pathname==='/api/ocr/health'&&req.method==='GET'){
   if(!claims.staff(user))claims.fail('Chỉ nhân viên được xem cấu hình OCR.',403);
   return json(res,200,ocr.health());
  }
  const ocrMatch=/^\/api\/staff\/claims\/(CLM-[\w-]{1,45})\/ocr$/.exec(url.pathname);
  if(ocrMatch&&req.method==='POST'){const data=await jsonBody(req);return json(res,202,{job:await ocr.enqueue(ocrMatch[1],user,data.force===true)});}
  if(url.pathname==='/api/mock-tax/verify'&&req.method==='POST'){
   if(!['STAFF','ASSESSOR','ADMIN'].includes(user.role))claims.fail('Chỉ nhân viên thẩm định được tra cứu hóa đơn mô phỏng.',403);
   const data=await jsonBody(req);return json(res,200,await require('./mock-tax').verify(data));
  }
  const rulesMatch=/^\/api\/staff\/claims\/(CLM-[\w-]{1,45})\/evaluate$/.exec(url.pathname);
  if(rulesMatch&&req.method==='POST'){await jsonBody(req);return json(res,200,await require('./rules').evaluate(rulesMatch[1],user));}
  const decisionMatch=/^\/api\/staff\/claims\/(CLM-[\w-]{1,45})\/decision$/.exec(url.pathname);
  if(decisionMatch&&req.method==='POST')return json(res,200,await require('./decisions').decide(user,decisionMatch[1],await jsonBody(req)));
  const settlementMatch=/^\/api\/staff\/claims\/(CLM-[\w-]{1,45})\/(lines|tranche)$/.exec(url.pathname);
  if(settlementMatch){
   if(!claims.staff(user))claims.fail('Chỉ nhân viên được xử lý chi trả.',403);
   const [,number,resource]=settlementMatch,settlement=require('./settlement');
   if(resource==='lines'&&req.method==='GET'){
    const origin=process.env.PUBLIC_ORIGIN||'http://'+req.headers.host;
    if((req.headers.origin&&req.headers.origin!==origin)||['same-site','cross-site'].includes(req.headers['sec-fetch-site']))
     claims.fail('Nguồn yêu cầu không hợp lệ.',403);
    return json(res,200,await settlement.getLines(user,number));
   }
   if(req.method==='POST'){
    const data=await jsonBody(req,resource==='lines'?4*1024*1024:undefined);
    return json(res,200,await (resource==='lines'?settlement.confirmLines:settlement.payTranche)(user,number,data));
   }
  }
  if(url.pathname==='/api/logout'&&req.method==='POST'){await auth.logout(req,res);return json(res,200,{ok:true});}
  if(url.pathname==='/api/me'&&req.method==='GET')return json(res,200,{user});
  if(url.pathname==='/api/assistant'&&req.method==='POST')return json(res,200,await require('./assistant').reply(user,await jsonBody(req)));
  if(url.pathname==='/api/staff/dashboard'&&req.method==='GET')return json(res,200,await require('./fraud').dashboard(user));
  const fraudMatch=/^\/api\/staff\/claims\/(CLM-[\w-]{1,45})\/fraud$/.exec(url.pathname);
  if(fraudMatch&&req.method==='GET')return json(res,200,await require('./fraud').forClaim(user,fraudMatch[1]));
  const staffMatch=/^\/api\/staff\/claims\/(CLM-[\w-]{1,45})(\/supplement)?$/.exec(url.pathname);
  if(staffMatch){
   if(staffMatch[2]&&req.method==='POST')return json(res,200,await staffApi.supplement(user,staffMatch[1],await jsonBody(req)));
   if(!staffMatch[2]&&req.method==='GET')return json(res,200,await staffApi.detail(user,staffMatch[1]));
  }
  if(url.pathname==='/api/bootstrap'&&req.method==='GET'){
   const [policies,records]=await Promise.all([claims.policies(user),claims.list(user)]);
   return json(res,200,{user,policies,claims:records});
  }
  if(url.pathname==='/api/claims'&&req.method==='GET')return json(res,200,{claims:await claims.list(user)});
  if(url.pathname==='/api/claims'&&req.method==='POST'){
   const number=await claims.submit(user,await jsonBody(req));
   if(process.env.OCR_AUTO!=='false')await ocr.enqueue(number).catch(e=>console.error('OCR enqueue pending:',e.message));
   return json(res,201,{claim:(await claims.list(user)).find(c=>c.id===number)});
  }
  if(url.pathname==='/api/notifications/read'&&req.method==='POST'){
   await query("UPDATE ins.NotificationOutbox SET ReadAt=COALESCE(ReadAt,SYSUTCDATETIME()) WHERE RecipientUserId=@uid AND ChannelCode='PORTAL'",{uid:user.id});
   return json(res,200,{ok:true});
  }
  if(url.pathname==='/api/uploads'&&req.method==='POST'){
   if(user.role!=='CUSTOMER')claims.fail('Chỉ khách hàng được tải chứng từ.',403);
   const category=url.searchParams.get('category');
   if(!['INVOICE','COST_STATEMENT','PRESCRIPTION','DISCHARGE_SUMMARY'].includes(category))claims.fail('Loại chứng từ không hợp lệ.');
   let name;try{name=decodeURIComponent(req.headers['x-file-name']||'');}catch{claims.fail('Tên tệp không hợp lệ.');}
   if(!name||name.length>260||/[\x00-\x1f/\\]/.test(name))claims.fail('Tên tệp không hợp lệ.');
   const buffer=await body(req,20*1024*1024);if(!buffer.length)claims.fail('Tệp rỗng.');
   const mime=mimeFor(buffer,name,category),id=crypto.randomUUID(),storage=id+path.extname(name).toLowerCase(),hash=crypto.createHash('sha256').update(buffer).digest('hex');
   await fs.mkdir(uploads,{recursive:true});const dest=path.join(uploads,storage);
   await fs.writeFile(dest,buffer,{flag:'wx'});
   if(mime==='image/heic'||mime==='image/heif'){
    try{await ocr.preview(dest);}catch{await fs.unlink(dest).catch(()=>{});claims.fail('Không đọc được ảnh HEIC/HEIF. Vui lòng xuất ảnh gốc sang JPG hoặc PNG.');}
   }
   try{await query(`SET XACT_ABORT ON; BEGIN TRANSACTION;
    DECLARE @lock int; EXEC @lock=sys.sp_getapplock @Resource=@uid,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;
    IF @lock<0 THROW 52006,'Upload busy',1;
    IF(SELECT COUNT(*) FROM ins.PortalUpload WHERE UserId=@uid AND DocumentFileId IS NULL)>=75 THROW 52007,'Too many pending uploads',1;
    INSERT ins.PortalUpload(UploadId,UserId,DocumentTypeCode,OriginalFileName,StorageKey,MimeType,FileSizeBytes,Sha256)
    VALUES(@id,@uid,@category,@name,@storage,@mime,@size,CONVERT(binary(32),@hash,2)); COMMIT;`,{id,uid:user.id,category,name,storage,mime,size:buffer.length,hash});}
   catch(e){await fs.unlink(dest).catch(()=>{});if(/Too many pending/.test(e.message))claims.fail('Có quá nhiều tệp chưa gửi. Hãy xóa bớt tệp hoặc hoàn tất hồ sơ.',409);throw e;}
   return json(res,201,{id,name,type:mime,size:buffer.length,category,sha256:hash});
  }
  const fileMatch=/^\/api\/files\/([a-f0-9-]{36}|doc-\d+)$/.exec(url.pathname);
  if(fileMatch&&req.method==='GET'){
   const id=fileMatch[1],doc=id.startsWith('doc-')?id.slice(4):null;
   const [rows]=await query(`SELECT TOP(1) StorageKey,MimeType,OriginalFileName FROM (
    SELECT u.StorageKey,u.MimeType,u.OriginalFileName FROM ins.PortalUpload u
    LEFT JOIN ins.DocumentFile d ON d.DocumentFileId=u.DocumentFileId LEFT JOIN ins.Claim c ON c.ClaimId=d.ClaimId
    WHERE CONVERT(nvarchar(36),u.UploadId)=@id AND (u.UserId=@uid OR (@all=1 AND c.ClaimId IS NOT NULL))
    UNION ALL SELECT f.StorageKey,f.MimeType,f.OriginalFileName FROM ins.DocumentFile f JOIN ins.Claim c ON c.ClaimId=f.ClaimId
    WHERE f.DocumentFileId=TRY_CONVERT(bigint,@doc) AND (c.CustomerUserId=@uid OR @all=1))x`,{id,doc,uid:user.id,all:claims.staff(user)?1:0});
   if(!rows[0])claims.fail('Không tìm thấy chứng từ.',404);
   const r=rows[0];if(!/^[a-f0-9-]{36}\.(png|jpe?g|heic|heif|pdf|xml)$/.test(r.StorageKey))claims.fail('Chứng từ chưa được chuyển sang kho lưu trữ mới.',404);
   let buffer;try{buffer=await fs.readFile(path.join(uploads,r.StorageKey));}catch{claims.fail('Tệp chứng từ không còn trên máy chủ.',404);}
   if(url.searchParams.get('preview')==='1'&&['image/heic','image/heif'].includes(r.MimeType)){
    buffer=await ocr.preview(path.join(uploads,r.StorageKey));
    res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(buffer);return;
   }
   res.writeHead(200,{'Content-Type':r.MimeType,'Cache-Control':'no-store','Content-Disposition':(url.searchParams.get('download')==='1'?'attachment':'inline')+"; filename*=UTF-8''"+encodeURIComponent(r.OriginalFileName),'X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox"});res.end(buffer);return;
  }
  const deleteMatch=/^\/api\/uploads\/([a-f0-9-]{36})$/.exec(url.pathname);
  if(deleteMatch&&req.method==='DELETE'){
   const [rows]=await query('DELETE ins.PortalUpload OUTPUT deleted.StorageKey WHERE UploadId=TRY_CONVERT(uniqueidentifier,@id) AND UserId=@uid AND DocumentFileId IS NULL',{id:deleteMatch[1],uid:user.id});
   if(rows[0])await fs.unlink(path.join(uploads,rows[0].StorageKey)).catch(()=>{});
   return json(res,200,{ok:true});
  }
  claims.fail('Không tìm thấy API.',404);
 }catch(e){
  const status=e.status||503;
  if(!e.status)console.error('API database/storage error:',e.message);
  json(res,status,{error:e.status?e.message:'Không kết nối được CSDL hoặc kho chứng từ. Vui lòng thử lại; bản nháp vẫn được giữ.'});
 }
}
module.exports={handle};
