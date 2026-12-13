/* Trợ lý hồ sơ trong cổng khách hàng: hỏi đáp về hồ sơ của chính khách hàng.
   Hiểu câu hỏi bằng mô hình chạy trên máy chủ dự án (không gửi dữ liệu ra dịch vụ AI bên ngoài). */
(function(){
 'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let open=false,busy=false;
 const history=[];
 async function ask(message){
  const r=await fetch('/api/assistant',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({message})});
  const data=await r.json().catch(()=>({}));
  if(!r.ok)throw Error(data.error||'Trợ lý đang bận, vui lòng thử lại.');
  return data;
 }
 function render(){
  const log=document.querySelector('#assistant-log');if(!log)return;
  log.innerHTML=history.map(m=>`<div class="as-msg ${m.who}">${esc(m.text).replace(/\n/g,'<br>')}${m.meta?`<small>${esc(m.meta)}</small>`:''}</div>`).join('')+(busy?'<div class="as-msg bot typing"><span></span><span></span><span></span></div>':'');
  const last=[...history].reverse().find(m=>m.who==='bot');
  document.querySelector('#assistant-chips').innerHTML=(last?.suggestions||[]).map(s=>`<button type="button" class="as-chip">${esc(s)}</button>`).join('');
  document.querySelectorAll('.as-chip').forEach(b=>b.onclick=()=>send(b.textContent));
  log.scrollTop=log.scrollHeight;
 }
 async function send(text){
  text=String(text||'').trim();if(!text||busy)return;
  history.push({who:'me',text});busy=true;render();
  try{const r=await ask(text);history.push({who:'bot',text:r.reply,suggestions:r.suggestions,meta:r.intent==='UNKNOWN'?'':'Hiểu là: '+({GREETING:'chào hỏi',THANKS:'cảm ơn',STATUS:'tình trạng hồ sơ',MISSING_DOCS:'chứng từ cần bổ sung',PAYMENT:'chi trả',REJECT_REASON:'lý do từ chối',REQUIRED_DOCS:'giấy tờ cần chuẩn bị',WAITING_PERIOD:'thời gian chờ',PHOTO_TIPS:'cách chụp chứng từ',HUMAN:'liên hệ nhân viên',XML_INVOICE:'hóa đơn điện tử XML'})[r.intent]+' · điểm khớp '+r.confidence.toFixed(2).replace('.',',')});}
  catch(e){history.push({who:'bot',text:e.message});}
  finally{busy=false;render();}
 }
 function toggle(force){
  open=force??!open;
  document.querySelector('#assistant-panel').hidden=!open;
  document.querySelector('#assistant-fab').setAttribute('aria-expanded',String(open));
  if(open){if(!history.length){history.push({who:'bot',text:'Chào bạn! Mình trả lời về tình trạng hồ sơ, chứng từ cần bổ sung, tiền chi trả và cách chụp chứng từ. Bạn có thể gõ có dấu hoặc không dấu.',suggestions:['Hồ sơ của tôi đến đâu rồi?','Tôi cần bổ sung gì?','Khi nào tôi nhận được tiền?']});}render();document.querySelector('#assistant-input').focus();}
 }
 function mount(){
  if(document.querySelector('#assistant-fab'))return;
  const wrap=document.createElement('div');wrap.className='assistant';
  wrap.innerHTML=`<section id="assistant-panel" class="as-panel" role="dialog" aria-label="Trợ lý hồ sơ" hidden>
   <header><div><strong>Trợ lý hồ sơ</strong><small>Tự động · chỉ xem hồ sơ của bạn</small></div><button type="button" class="as-close" aria-label="Đóng trợ lý">×</button></header>
   <div id="assistant-log" class="as-log" aria-live="polite"></div>
   <div id="assistant-chips" class="as-chips"></div>
   <form id="assistant-form" class="as-form"><input id="assistant-input" maxlength="500" autocomplete="off" placeholder="Hỏi về hồ sơ của bạn…" aria-label="Câu hỏi"><button type="submit" aria-label="Gửi">➤</button></form>
  </section>
  <button type="button" id="assistant-fab" class="as-fab" aria-expanded="false" aria-controls="assistant-panel"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01"/></svg><span>Trợ lý hồ sơ</span></button>`;
  document.body.append(wrap);
  document.querySelector('#assistant-fab').onclick=()=>toggle();
  document.querySelector('.as-close').onclick=()=>toggle(false);
  document.querySelector('#assistant-form').onsubmit=e=>{e.preventDefault();const i=document.querySelector('#assistant-input');const v=i.value;i.value='';send(v);};
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&open)toggle(false);});
 }
 const B=window.ClaimBridge;
 (B&&B.ready?B.ready:Promise.resolve()).then(b=>{if(!b||b.user?.role==='CUSTOMER')mount();}).catch(()=>{});
})();
