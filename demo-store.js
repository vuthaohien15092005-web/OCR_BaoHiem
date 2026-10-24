/* Browser-only adapter. Files are kept in IndexedDB; records synchronize via localStorage.
   Replace this adapter with authenticated backend APIs for SQL Server integration. */
(function () {
 'use strict';
 const KEY='claimdesk-v1', DRAFT='claimdesk-customer-draft-v1', USER='demo.customer.a';
 const uuid=()=>crypto.randomUUID();
 const dateISO=()=>{const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());return ['year','month','day'].map(k=>p.find(v=>v.type===k).value).join('-');};
 const displayDate=v=>v?String(v).split('-').reverse().join('/'):'—';
 function read(){const value=JSON.parse(localStorage.getItem(KEY)||'[]');if(!Array.isArray(value))throw Error('Dữ liệu hồ sơ không hợp lệ.');return value;}
 function write(data){localStorage.setItem(KEY,JSON.stringify(data));window.dispatchEvent(new CustomEvent('claimdesk-changed'));}
 let connection;
 function db(){if(!connection)connection=new Promise((resolve,reject)=>{const req=indexedDB.open('claimdesk-files-v1',1);req.onupgradeneeded=()=>req.result.createObjectStore('files',{keyPath:'id'});req.onsuccess=()=>resolve(req.result);req.onerror=()=>{connection=null;reject(req.error);};});return connection;}
 async function fileOp(mode,fn){const database=await db();return new Promise((resolve,reject)=>{const tx=database.transaction('files',mode);let value;const req=fn(tx.objectStore('files'));if(req)req.onsuccess=()=>value=req.result;tx.oncomplete=()=>resolve(value);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Không lưu được chứng từ.'));});}
 async function putFile(file,category){const meta={id:uuid(),name:file.name,type:file.type,size:file.size,category,createdAt:new Date().toISOString()};await fileOp('readwrite',s=>s.put({...meta,blob:file}));return meta;}
 const getFile=id=>fileOp('readonly',s=>s.get(id));
 const deleteFile=id=>fileOp('readwrite',s=>s.delete(id));
 const ownerName='Nguyễn Văn An';
 const family=[{id:'SELF',name:ownerName,identity:'DEMO-ID-A001',relation:'Bản thân'},{id:'SPOUSE',name:'Trần Thu Hà',identity:'DEMO-ID-A002',relation:'Vợ'},{id:'CHILD',name:'Nguyễn Gia Bảo',identity:'DEMO-ID-A003',relation:'Con'}];
 const ranges=[['2026-01-01','2026-12-31'],['2025-01-01','2027-12-31'],['2026-10-01','2027-09-30'],['2026-06-01','2027-05-31'],['2025-01-01','2026-09-30'],['2026-01-01','2026-12-31'],['2025-01-01','2027-12-31']];
 const policies=ranges.map((range,i)=>{const n=String(i+1).padStart(3,'0');return{id:'HD-DEMO-'+n,start:range[0],end:range[1],owner:ownerName,members:(i===0?family:[family[0]]).map(m=>({...m,id:'MB-DEMO-'+n+'-'+m.id}))};});
 function requiredDocs(treatment){return ['INVOICE','COST_STATEMENT',treatment==='INPATIENT'?'DISCHARGE_SUMMARY':'PRESCRIPTION'];}
 function status(c){return c.decision?.type==='supplement'?'NEEDS_INFO':c.decision?.type==='reject'?'REJECTED':c.decision?.type==='approve'?'APPROVED':'PROCESSING';}
 function getDraft(){try{return JSON.parse(localStorage.getItem(DRAFT)||'null');}catch{return null;}}
 function saveDraft(draft){localStorage.setItem(DRAFT,JSON.stringify(draft));}
 function clearDraft(){localStorage.removeItem(DRAFT);}
 function ownClaims(){return read().filter(c=>c.portal===true&&c.customerId===USER).sort((a,b)=>String(b.submittedAt).localeCompare(String(a.submittedAt)));}
 async function submit(form,files,existingId){
  const policy=policies.find(p=>p.id===form.policy),member=policy?.members.find(m=>m.id===form.member);
  if(!policy||!member)throw Error('Vui lòng chọn đúng hợp đồng và người được bảo hiểm.');
  if(!requiredDocs(form.treatment).every(type=>files.some(f=>f.category===type)))throw Error('Vui lòng đính kèm đầy đủ chứng từ bắt buộc.');
  for(const f of files){if(!(await getFile(f.id))?.blob)throw Error('Một chứng từ không còn trong bộ nhớ. Vui lòng chọn lại tệp.');}
  const all=read(),old=existingId?all.find(c=>c.id===existingId&&c.customerId===USER&&c.portal):null;
  if(existingId&&(!old||status(old)!=='NEEDS_INFO'))throw Error('Hồ sơ không còn ở trạng thái chờ bổ sung. Vui lòng tải lại danh sách.');
  if(old){const keys=['policy','member','treatment','visitDate','admissionDate','dischargeDate','hospital','province','diagnosis','payee','bank','bankAccount'];const sameForm=keys.every(k=>String(old.portalForm[k]||'')===String(form[k]||''));const sameFiles=JSON.stringify((old.portalFiles||[]).map(f=>f.id).sort())===JSON.stringify(files.map(f=>f.id).sort());if(sameForm&&sameFiles)throw Error('Vui lòng cập nhật thông tin hoặc chứng từ theo yêu cầu trước khi gửi bổ sung.');}
  const now=new Date(),iso=now.toISOString(),today=dateISO();
  let id=old?.id||`CLM-${today.replaceAll('-','')}-${uuid().slice(0,6).toUpperCase()}`;
  while(!old&&all.some(c=>c.id===id))id=`CLM-${today.replaceAll('-','')}-${uuid().slice(0,6).toUpperCase()}`;
  const {amount:unusedRequestedAmount,...customerForm}=form;
  const data={...customerForm,insuredName:member.name,identity:member.identity,policyStart:policy.start,policyEnd:policy.end};
  const previous=old?[...(old.submissionHistory||[]),{form:old.portalForm,files:old.portalFiles,submittedAt:old.updatedAt||old.submittedAt,decision:old.decision}]:[];
  const record={...(old||{}),id,portal:true,customerId:USER,portalForm:data,portalFiles:files,submissionHistory:previous,
   submittedAt:old?.submittedAt||iso,updatedAt:iso,name:member.name,policy:policy.id,amount:old?.amount??null,
   route:'yellow',alert:old?'Đã bổ sung · chờ kiểm tra':'Mới tiếp nhận · chờ OCR',score:null,ocrPending:true,
   date:today,time:now.toLocaleTimeString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit'}),
   benefit:'Chăm sóc y tế',visit:displayDate(form.treatment==='INPATIENT'?form.admissionDate:form.visitDate),hospital:form.hospital,
   invoice:'',ocrInvoice:'',ocrName:'',ocrDate:'',ocrAmount:null,duplicate:false,limit:null,missing:false,blurry:false,advanced:false,
   logs:[...(old?.logs||[]),{time:now.toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}),actor:ownerName,text:old?'Khách hàng gửi bổ sung chứng từ; chờ nhân viên kiểm tra lại.':'Khách hàng gửi hồ sơ và chứng từ qua cổng khách hàng. Chưa thực hiện OCR.'}],decision:null,
   notifications:old?.notifications||[]};
  const next=old?all.map(c=>c.id===id?record:c):[record,...all];write(next);clearDraft();return record;
 }
 window.ClaimBridge={USER,KEY,DRAFT,policies,requiredDocs,status,read,write,ownClaims,getDraft,saveDraft,clearDraft,putFile,getFile,deleteFile,submit,dateISO,displayDate};
})();
