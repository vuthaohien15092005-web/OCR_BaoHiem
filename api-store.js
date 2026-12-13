/* SQL Server API adapter. Only the unsent draft is kept in sessionStorage. */
(function(){
 'use strict';
 let user=null,policies=[],records=[],refreshing=false,pending=null;
 // crypto.randomUUID chỉ có trên HTTPS/localhost; điện thoại vào qua http://<IP-LAN> vẫn cần mã yêu cầu.
 const uuid=()=>crypto.randomUUID?crypto.randomUUID():'10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16));
 if(!crypto.randomUUID)crypto.randomUUID=uuid;
 const requiredDocs=t=>['INVOICE','COST_STATEMENT',t==='INPATIENT'?'DISCHARGE_SUMMARY':'PRESCRIPTION'];
 const dateISO=()=>{const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());return ['year','month','day'].map(k=>p.find(v=>v.type===k).value).join('-');};
 async function request(url,options={}){
  const response=await fetch(url,{credentials:'same-origin',...options});
  if(response.status===401){location.replace('/login/?next='+encodeURIComponent(location.pathname+location.hash));throw Error('Vui lòng đăng nhập lại.');}
  if(!response.ok){const data=await response.json().catch(()=>({}));throw Error(data.error||'Không kết nối được máy chủ.');}return response;
 }
 const json=async(url,data,method='POST')=>(await request(url,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})).json();
 async function refresh(){if(refreshing)return;refreshing=true;try{const data=await(await request('/api/bootstrap')).json();if(data.user.id!==user.id||data.user.role!==user.role){location.reload();return;}policies=data.policies;records=data.claims;window.dispatchEvent(new CustomEvent('claimdesk-changed'));}finally{refreshing=false;}}
 const status=c=>c.decision?.type==='supplement'?'NEEDS_INFO':c.decision?.type==='reject'?'REJECTED':c.decision?.type==='approve'?'APPROVED':'PROCESSING';
 function draftKey(){if(!user)throw Error('Chưa đăng nhập.');return 'claimdesk-sql-draft-'+user.id;}
 function getDraft(){try{return JSON.parse(sessionStorage.getItem(draftKey())||'null');}catch{return null;}}
 const saveDraft=v=>sessionStorage.setItem(draftKey(),JSON.stringify(v)),clearDraft=()=>sessionStorage.removeItem(draftKey());
 async function submit(form,files,existingId){
  const signature=JSON.stringify({form,files:files.map(f=>f.id),existingId});
  if(pending?.signature!==signature)pending={signature,id:uuid()};
  const old=records.find(c=>c.id===existingId);
  const data=await json('/api/claims',{form,fileIds:files.map(f=>f.id),existingId,version:old?.version,requestId:pending.id});
  records=[data.claim,...records.filter(c=>c.id!==data.claim.id)];pending=null;clearDraft();window.dispatchEvent(new CustomEvent('claimdesk-changed'));return data.claim;
 }
 async function putFile(file,category){return(await request('/api/uploads?category='+encodeURIComponent(category),{method:'POST',headers:{'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent(file.name)},body:file})).json();}
 async function getFile(id,options={}){return {blob:await(await request('/api/files/'+encodeURIComponent(id)+(options.preview?'?preview=1':''))).blob()};}
 async function deleteFile(id){await request('/api/uploads/'+encodeURIComponent(id),{method:'DELETE'});}
 async function markRead(){await json('/api/notifications/read',{});records.forEach(c=>(c.notifications||[]).forEach(n=>n.read=true));}
 async function logout(){await json('/api/logout',{});clearDraft();records=[];policies=[];user=null;location.replace('/login/');}
 const B={KEY:'claimdesk-sql',get USER(){return user?.id;},get user(){return user;},get policies(){return policies;},get DRAFT(){return draftKey();},requiredDocs,status,
  read:()=>structuredClone(records),write:()=>{throw Error('Dữ liệu chỉ được cập nhật qua API có phân quyền.');},ownClaims:()=>records.filter(c=>c.customerId===user?.id),
  getDraft,saveDraft,clearDraft,putFile,getFile,deleteFile,submit,markRead,refresh,logout,
  staffDetail:async id=>(await request('/api/staff/claims/'+encodeURIComponent(id))).json(),
  evaluate:async id=>json('/api/staff/claims/'+encodeURIComponent(id)+'/evaluate',{}),
  startOcr:async(id,force=false)=>json('/api/staff/claims/'+encodeURIComponent(id)+'/ocr',{force}),
  decide:async(id,data)=>json('/api/staff/claims/'+encodeURIComponent(id)+'/decision',data),
  settlementLines:async id=>(await request('/api/staff/claims/'+encodeURIComponent(id)+'/lines')).json(),
  confirmLines:async(id,data)=>json('/api/staff/claims/'+encodeURIComponent(id)+'/lines',data),
  payTranche:async(id,data)=>json('/api/staff/claims/'+encodeURIComponent(id)+'/tranche',data),
  requestSupplement:async(id,data)=>json('/api/staff/claims/'+encodeURIComponent(id)+'/supplement',data),
  fraud:async id=>(await request('/api/staff/claims/'+encodeURIComponent(id)+'/fraud')).json(),
  dashboard:async()=>(await request('/api/staff/dashboard')).json(),
  dateISO,displayDate:v=>v?String(v).split('-').reverse().join('/'):'—'};
 window.ClaimBridge=B;
 B.ready=(async()=>{const data=await(await request('/api/bootstrap')).json();user=data.user;policies=data.policies;records=data.claims;return B;})();
})();
