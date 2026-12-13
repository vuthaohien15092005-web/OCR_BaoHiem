(function(){
 'use strict';
 const B=window.ClaimBridge,$=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const paths={search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',file:'<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6M8 13h8m-8 4h5"/>',refresh:'<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 7a7 7 0 0 1 12-1l2 6M4 12l2 6a7 7 0 0 0 12-1"/>',arrow:'<path d="M5 12h14m-5-5 5 5-5 5"/>',back:'<path d="M19 12H5m5-5-5 5 5 5"/>',download:'<path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>',check:'<path d="m5 12 4 4L19 6"/>',shield:'<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z"/><path d="m8 12 3 3 5-6"/>',ban:'<circle cx="12" cy="12" r="8.5"/><path d="m6 6 12 12"/>',inbox:'<path d="M4 13h4l2 3h4l2-3h4"/><path d="M5.5 6.5 4 13v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5l-1.5-6.5A2 2 0 0 0 16.6 5H7.4a2 2 0 0 0-1.9 1.5Z"/>',clipboard:'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v3H9zM8.5 13l2.5 2.5 4.5-5"/>',wallet:'<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h2M7 6l9-3 1 3"/>'};
 const icon=n=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[n]||paths.file}</svg>`;
 const time=(v,short=false)=>v?new Date(v).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric',...(!short?{hour:'2-digit',minute:'2-digit'}:{})}):'—';
 const date=v=>v?String(v).slice(0,10).split('-').reverse().join('/'):'—';
 const amount=v=>v==null?'Chưa xác định':new Intl.NumberFormat('vi-VN').format(v)+' ₫';
 const types={INVOICE:'Hóa đơn tài chính',COST_STATEMENT:'Bảng kê chi phí',PRESCRIPTION:'Đơn thuốc',DISCHARGE_SUMMARY:'Giấy ra viện'};
 const tabs=[{label:'Từ chối tự động',color:'red',desc:'Kết quả đánh dấu ban đầu cần nhân viên kiểm tra và xác nhận.',symbol:'ban'},
 {label:'Cần bổ sung',color:'amber',desc:'Theo dõi hồ sơ thiếu chứng từ hoặc cần chụp lại tài liệu.',symbol:'inbox'},
 {label:'Chờ thẩm định',color:'green',desc:'Tiếp nhận, kiểm tra chứng từ và thẩm định điều kiện bảo hiểm.',symbol:'clipboard'},
 {label:'Chờ chi trả',color:'blue',desc:'Xác định số tiền và đối soát tài khoản sau khi đã duyệt điều kiện.',symbol:'wallet'},
 {label:'Đã chi trả',color:'green',desc:'Tra cứu các hồ sơ đã hoàn tất chi trả và lịch sử xử lý.',symbol:'check'}];
 let screen='queue',active=2,query='',treatment='',fromDate='',page=1,preview=false,selected=null,detail=null,detailTab='overview',docType='INVOICE',docIndex=0,zoom=100,rotation=0;
 let loadToken=0,viewerToken=0,urls=[],currentBlob=null,posting=false,lastSync=new Date(),timer;
 const previewClaims=[['PREVIEW-001','Nguyễn Văn An','AUTO_REJECTED',0,'ERR_WAITING_PERIOD_COMMON'],['PREVIEW-002','Nguyễn Văn An','PENDING_INFO',1,'PENDING_REUPLOAD_INVOICE'],['PREVIEW-003','Nguyễn Văn An','MANUAL_REVIEW',2,null],['PREVIEW-004','Nguyễn Văn An','PAYMENT_SETTLEMENT',3,null]].map((r,i)=>({
  id:r[0],name:r[1],policy:'HD-DEMO-001',version:1,workflowStatus:r[2],submittedAt:'2026-10-23T02:'+String(15+i*9).padStart(2,'0')+':00Z',updatedAt:'2026-10-23T03:00:00Z',amount:null,
  portalForm:{policy:'HD-DEMO-001',member:'MB-DEMO-001-SELF',insuredName:'Nguyễn Văn An',identity:'DEMO-ID-A001',treatment:'OUTPATIENT',visitDate:'2026-10-15',hospital:'CƠ SỞ Y TẾ MÔ PHỎNG OCR DEMO',province:'Hà Nội',diagnosis:'Viêm họng cấp, không đặc hiệu (J02.9)',payee:'Nguyễn Văn An',bank:'Ngân hàng mô phỏng',bankAccount:'001234567890'},
  portalFiles:['01_hoa-don.png','02_bang-ke.png','03_don-thuoc.png'].map((name,j)=>({id:'preview-'+j,name,category:['INVOICE','COST_STATEMENT','PRESCRIPTION'][j],size:1400000,type:'image/png'})),
  evaluationSummary:{route:i===0?'AUTO_REJECTED':i===1?'PENDING_INFO':null,issue:r[4]},submissionHistory:[],notifications:[],settlementStage:i===3?'WAITING_AMOUNT_ENTRY':null
 }));
 function records(){return preview?previewClaims:B.read();}
 function queueIndex(c){return c.workflowStatus==='AUTO_REJECTED'?0:c.workflowStatus==='PENDING_INFO'?1:c.workflowStatus==='PAYMENT_SETTLEMENT'?3:c.workflowStatus==='PAID'?4:2;}
 const pending=c=>!['REJECTED','PAID','DRAFT'].includes(c.workflowStatus);
 const inQueue=c=>pending(c)||c.workflowStatus==='PAID';
 const canRequest=c=>['SUBMITTED','PROCESSING','MANUAL_REVIEW','AUTO_REJECTED','PENDING_INFO'].includes(c.workflowStatus);
 function status(c){
  const labels={SUBMITTED:['Chờ OCR','gray'],PROCESSING:['Đang kiểm tra','gray'],AUTO_REJECTED:['Chờ xác nhận từ chối','red'],PENDING_INFO:['Chờ khách bổ sung','amber'],MANUAL_REVIEW:['Chờ thẩm định','green'],PAYMENT_SETTLEMENT:['Chờ xác định tiền','blue'],REJECTED:['Đã từ chối','red'],PAID:['Đã chi trả','green']};
  if(c.partiallyPaid)return '<span class="pill amber"><i></i>Đã trả một phần</span>';
  const [text,color]=labels[c.workflowStatus]||['Đang tiếp nhận','gray'];return `<span class="pill ${color}"><i></i>${text}</span>`;
 }
 function toast(message){$('#toast').textContent=message;$('#toast').classList.add('show');clearTimeout(timer);timer=setTimeout(()=>$('#toast').classList.remove('show'),4500);}
 let enterTimer;
 function enterView(){const m=$('#main');m.classList.remove('view-enter');void m.offsetWidth;m.classList.add('view-enter');clearTimeout(enterTimer);enterTimer=setTimeout(()=>m.classList.remove('view-enter'),700);}
 const skeleton='<div class="skeleton-workspace" aria-hidden="true"><div class="panel skeleton-panel"><div class="skeleton w40"></div><div class="skeleton block"></div></div><div class="panel skeleton-panel"><div class="skeleton w60"></div><div class="skeleton"></div><div class="skeleton w80"></div><div class="skeleton"></div><div class="skeleton w40"></div><div class="skeleton w80"></div></div></div>';
 function revoke(){urls.forEach(URL.revokeObjectURL);urls=[];currentBlob=null;}
 function previewBanner(){return preview?'<div class="preview-banner"><span><b>MẪU GIAO DIỆN</b> · Dữ liệu minh họa, không lưu vào CSDL</span><button class="btn small" id="exit-preview">Về dữ liệu SQL</button></div>':'';}
 function bindPreview(){if($('#exit-preview'))$('#exit-preview').onclick=()=>{preview=false;selected=null;location.hash='#queue';renderQueue();window.scrollTo(0,0);};}
 function heading(title,description,eyebrow='KHÔNG GIAN THẨM ĐỊNH',buttons=''){return `<div class="page-title"><div><div class="eyebrow">${eyebrow}</div><h1>${title}</h1><p class="subtitle">${description}</p></div><div class="actions">${buttons}</div></div>`;}
 function syncHeader(){
  const hideListMetadata=['queue','history','dashboard'].includes(screen);
  $('.sql-status').style.display=hideListMetadata?'none':'';
  $('#today').style.display=hideListMetadata?'none':'';
  $('#nav-count').textContent=records().filter(pending).length;
  $('#today').textContent=time(new Date().toISOString(),true);
  $$('[data-screen]').forEach(a=>{const on=a.dataset.screen===(screen==='detail'?'queue':screen);a.classList.toggle('active',on);if(on)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
  $('#breadcrumb').textContent=({queue:'Hàng đợi hồ sơ',detail:'Chi tiết hồ sơ',history:'Lịch sử xử lý',guide:'Hướng dẫn nghiệp vụ',dashboard:'Bảng điều hành'})[screen];
 }
 function stats(){
  const cs=records().filter(inQueue);
  return '<section class="stats" aria-label="Tổng quan hàng đợi">'+tabs.map((t,i)=>`<div class="stat ${t.color}"><div class="stat-head"><span>${t.label}</span><span class="stat-icon">${icon(t.symbol)}</span></div><strong>${String(cs.filter(c=>queueIndex(c)===i).length).padStart(2,'0')}</strong><small>${['Cần xác nhận của nhân viên','Đang chờ hoàn thiện chứng từ','Bao gồm hồ sơ mới chờ OCR','Đã được duyệt điều kiện','Hồ sơ đã hoàn tất'][i]}</small></div>`).join('')+'</section>';
 }
 function toolbar(){return `<div class="toolbar"><label class="search">${icon('search')}<input id="claim-search" aria-label="Tìm hồ sơ" placeholder="Tìm mã hồ sơ, khách hàng, hợp đồng..." value="${esc(query)}"></label><select id="treatment-filter" aria-label="Loại điều trị"><option value="">Tất cả điều trị</option><option value="OUTPATIENT" ${treatment==='OUTPATIENT'?'selected':''}>Ngoại trú</option><option value="INPATIENT" ${treatment==='INPATIENT'?'selected':''}>Nội trú</option></select><input id="date-filter" type="date" aria-label="Ngày gửi hồ sơ" value="${esc(fromDate)}"><button class="btn small" id="reset-filters">↺ Đặt lại</button></div>`;}
 function filtered(){return records().filter(c=>(screen==='history'||inQueue(c)&&queueIndex(c)===active)&&(!treatment||c.portalForm.treatment===treatment)&&(!fromDate||localDate(c.submittedAt)===fromDate)&&(!query||[c.id,c.name,c.policy].some(v=>String(v).toLocaleLowerCase('vi').includes(query.toLocaleLowerCase('vi')))));}
 function localDate(v){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(v));return ['year','month','day'].map(k=>parts.find(p=>p.type===k).value).join('-');}
 function tableShell(){return '<div class="table-scroll"><table><thead><tr><th scope="col">HỒ SƠ / NGÀY TIẾP NHẬN</th><th scope="col">NGƯỜI ĐƯỢC BẢO HIỂM</th><th scope="col">ĐIỀU TRỊ</th><th scope="col">TRẠNG THÁI / CẢNH BÁO</th><th scope="col"></th></tr></thead><tbody id="claim-rows"></tbody></table></div><div class="table-bottom"><span id="result-count"></span><div class="pagination" id="pagination"></div></div>';}
 function renderQueue(){
  screen='queue';selected=null;detail=null;revoke();const all=records().filter(inQueue);
  $('#main').innerHTML=previewBanner()+heading('Hàng đợi hồ sơ','Mỗi hồ sơ, một quyết định rõ ràng. Theo dõi và xử lý yêu cầu quyền lợi.','KHÔNG GIAN THẨM ĐỊNH',`<button class="btn" id="refresh">${icon('refresh')}Làm mới</button><button class="btn" id="export">${icon('download')}Xuất danh sách</button>`)+stats()+
   `<section class="panel"><div class="panel-head"><div><h2>Danh sách hồ sơ</h2><p>${tabs[active].desc}</p></div><span class="subtle-label">Cập nhật ${time(lastSync.toISOString()).split(' ')[0]}</span></div><div class="queue-tabs" role="tablist" aria-label="Phân luồng hồ sơ">${tabs.map((t,i)=>`<button class="queue-tab ${active===i?'active':''}" role="tab" aria-selected="${active===i}" data-tab="${i}">${t.label}<b>${all.filter(c=>queueIndex(c)===i).length}</b></button>`).join('')}</div>${toolbar()}<div id="results">${tableShell()}</div></section>`;
  bindPreview();syncHeader();bindFilters();renderRows();
  $$('[data-tab]').forEach(b=>b.onclick=()=>{active=Number(b.dataset.tab);page=1;renderQueue();});
  $('#refresh').onclick=refresh;$('#export').onclick=exportCsv;
 }
 function bindFilters(){
  $('#claim-search').oninput=e=>{query=e.target.value;page=1;renderRows();};
  $('#treatment-filter').onchange=e=>{treatment=e.target.value;page=1;renderRows();};
  $('#date-filter').onchange=e=>{fromDate=e.target.value;page=1;renderRows();};
  $('#reset-filters').onclick=()=>{query='';treatment='';fromDate='';page=1;screen==='history'?renderHistory():renderQueue();};
 }
 function renderRows(){
  const list=filtered(),pages=Math.max(1,Math.ceil(list.length/8));page=Math.min(page,pages);
  if(!list.length){
   const hasFilters=!!(query||treatment||fromDate);
   $('#results').innerHTML=`<div class="empty"><div class="empty-icon">${icon('file')}</div><h3>${hasFilters?'Không có hồ sơ phù hợp':screen==='queue'&&active===4?'Chưa có hồ sơ đã chi trả':'Chưa có hồ sơ trong hàng đợi này'}</h3><p>${hasFilters?'Thử thay đổi từ khóa, ngày gửi hoặc loại điều trị.':screen==='queue'&&active===4?'Hồ sơ sẽ xuất hiện tại đây sau khi hoàn tất chi trả.':'Hồ sơ từ cổng khách hàng sẽ xuất hiện tại đây sau khi gửi. Các số liệu được đọc trực tiếp từ SQL Server.'}</p>${!preview?'<button class="btn" id="preview-layout">Xem bố cục với dữ liệu minh họa →</button>':''}</div>`;
   if($('#preview-layout'))$('#preview-layout').onclick=()=>{preview=true;query='';treatment='';fromDate='';page=1;renderQueue();window.scrollTo(0,0);};return;
  }
  if(!$('#claim-rows'))$('#results').innerHTML=tableShell();
  $('#claim-rows').innerHTML=list.slice((page-1)*8,page*8).map(c=>`<tr><td><strong>${esc(c.id)}</strong><small>${time(c.submittedAt)}</small></td><td><div class="name-cell"><span class="avatar">${esc(c.name.split(' ').slice(-2).map(v=>v[0]).join(''))}</span><div><strong>${esc(c.name)}</strong><small>${esc(c.policy)}</small></div></div></td><td>${c.portalForm.treatment==='INPATIENT'?'Nội trú':'Ngoại trú'}<small>${c.portalFiles.length} tệp chứng từ</small></td><td>${status(c)}<small>${esc(c.evaluationSummary?.issue||(['SUBMITTED','PROCESSING'].includes(c.workflowStatus)?'Chờ đọc chứng từ OCR':'Phiên bản dữ liệu '+c.version))}</small></td><td><button class="row-action" data-open="${esc(c.id)}">Xem hồ sơ${icon('arrow')}</button></td></tr>`).join('');
  $('#result-count').textContent=`Hiển thị ${(page-1)*8+1}–${Math.min(page*8,list.length)} trên ${list.length} hồ sơ`;
  $('#pagination').innerHTML=`<button id="prev-page" aria-label="Trang trước" ${page===1?'disabled':''}>‹</button><button class="current" aria-label="Trang hiện tại">${page}</button><span>/ ${pages}</span><button id="next-page" aria-label="Trang sau" ${page===pages?'disabled':''}>›</button>`;
  $('#prev-page').onclick=()=>{page--;renderRows();};$('#next-page').onclick=()=>{page++;renderRows();};
  $$('[data-open]').forEach(b=>b.onclick=()=>{location.hash='#claim/'+encodeURIComponent(b.dataset.open);});
 }
 async function refresh(){
  if(preview){toast('Đây là dữ liệu minh họa. Chọn “Về dữ liệu SQL” để xem hồ sơ thực.');return;}
  const button=$('#refresh');if(button)button.disabled=true;
  try{await B.refresh();lastSync=new Date();toast('Đã cập nhật dữ liệu từ SQL Server.');}catch(e){toast(e.message);}finally{if(button?.isConnected)button.disabled=false;}
 }
 function renderHistory(){
  screen='history';selected=null;revoke();$('#main').innerHTML=previewBanner()+heading('Lịch sử tiếp nhận & xử lý','Tra cứu hồ sơ đã gửi và mở từng hồ sơ để xem nhật ký thay đổi.','NHẬT KÝ NGHIỆP VỤ',`<button class="btn" id="export">${icon('download')}Xuất danh sách</button>`)+`<section class="panel"><div class="panel-head"><div><h2>Tra cứu hồ sơ</h2><p>Giữ lịch sử các lần bổ sung và yêu cầu từ nhân viên.</p></div><span class="pill gray">${records().length} hồ sơ</span></div>${toolbar()}<div id="results">${tableShell()}</div></section>`;
  bindPreview();syncHeader();bindFilters();renderRows();$('#export').onclick=exportCsv;
 }
 function exportCsv(){
  const rows=[['Mã hồ sơ','Người được bảo hiểm','Hợp đồng','Điều trị','Ngày tiếp nhận','Trạng thái'],...filtered().map(c=>[c.id,c.name,c.policy,c.portalForm.treatment==='INPATIENT'?'Nội trú':'Ngoại trú',time(c.submittedAt),c.workflowStatus])];
  const cell=v=>{let s=String(v??'');if(/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
  const blob=new Blob(['\uFEFF'+rows.map(r=>r.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=preview?'OCR_BaoHiem-minh-hoa.csv':'OCR_BaoHiem-danh-sach.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Đã xuất danh sách theo bộ lọc hiện tại.');
 }
 function sampleDetail(c){
  const p=B.policies.find(p=>p.id===c.policy);
  return {policy:{PolicyNumber:c.policy,EffectiveDate:p?.start||'2026-01-01',ExpiryDate:p?.end||'2026-12-31',OwnerName:c.name,InsuredName:c.name,MemberNumber:c.portalForm.member,IdentityNumber:c.portalForm.identity,DateOfBirth:'1992-03-15',StatusAtEvent:null},
   evaluation:null,checks:[],comparisons:[],extractions:[],events:[{EventType:'PREVIEW',OccurredAt:c.submittedAt,ActorName:'Dữ liệu minh họa',DetailsJson:null}],submissions:[{SubmissionNo:1,DataVersion:1,SubmittedAt:c.submittedAt}],supplementItems:[],healthDeclarations:[],settlement:null,ocrJob:null,extractionRuns:[]};
 }
 async function openDetail(id,keep=false){
  const c=records().find(c=>c.id===id);if(!c){screen='queue';$('#main').innerHTML=heading('Không tìm thấy hồ sơ','Hồ sơ có thể vừa thay đổi. Hãy tải lại hàng đợi.','','<a class="btn" href="#queue">Về hàng đợi</a>');syncHeader();return;}
  screen='detail';selected=c;const token=++loadToken;
  if(!keep){detailTab='overview';docType='INVOICE';docIndex=0;zoom=100;rotation=0;revoke();detail=null;}
  $('#main').innerHTML='<div class="loading" role="status">Đang mở hồ sơ và chứng từ từ SQL Server…</div>'+skeleton;syncHeader();
  try{const [data,fraud]=preview?[sampleDetail(c),null]:await Promise.all([B.staffDetail(c.id),B.fraud(c.id).catch(()=>null)]);data.fraud=fraud;if(token!==loadToken||screen!=='detail'||selected?.id!==id)return;detail=data;renderDetail();if(!keep)enterView();}
  catch(e){if(token!==loadToken)return;$('#main').innerHTML=`<a href="#queue" class="top-link">← Về hàng đợi</a><section class="panel empty"><h3>Không mở được hồ sơ</h3><p>${esc(e.message)}</p><button class="btn" id="retry-detail">Thử lại</button></section>`;$('#retry-detail').onclick=()=>openDetail(id);}
 }
 function renderDetail(){
  if(!selected||!detail)return;const c=selected,f=c.portalForm;
  $('#main').innerHTML=previewBanner()+`<a class="top-link" href="#queue">${icon('back')}Quay lại hàng đợi</a><div class="detail-heading"><div><div class="eyebrow">KHÔNG GIAN XỬ LÝ HỒ SƠ</div><h1>${esc(c.id)}</h1><div class="detail-meta"><span>${esc(c.name)}</span><span>·</span><span>Tiếp nhận ${time(c.submittedAt)}</span><span>·</span><span>Phiên bản ${c.version}</span></div></div><div class="actions">${status(c)}<button class="btn primary small" id="start-ocr" ${preview||['QUEUED','RUNNING'].includes(detail.ocrJob?.StatusCode)||!['SUBMITTED','PROCESSING','MANUAL_REVIEW'].includes(c.workflowStatus)?'disabled':''}>${['QUEUED','RUNNING'].includes(detail.ocrJob?.StatusCode)?'Đang đọc OCR':detail.ocrJob?'Đọc lại OCR':'Đọc chứng từ OCR'}</button><button class="btn small" id="evaluate-rules" ${preview||['QUEUED','RUNNING'].includes(detail.ocrJob?.StatusCode)||!['SUBMITTED','PROCESSING','MANUAL_REVIEW','AUTO_REJECTED','PENDING_INFO','PAYMENT_SETTLEMENT'].includes(c.workflowStatus)?'disabled':''}>Đối chiếu quy tắc</button><button class="btn small" id="refresh-detail">${icon('refresh')}Làm mới</button></div></div><div class="workspace"><section class="panel document-panel" aria-label="Chứng từ gốc"><div class="panel-head"><div><h2>Chứng từ gốc</h2><p>${c.portalFiles.length} tệp · ${f.treatment==='INPATIENT'?'Điều trị nội trú':'Điều trị ngoại trú'}</p></div><span class="pill gray">${preview?'Minh họa':'Khách hàng tải lên'}</span></div><div class="doc-tabs" role="tablist" aria-label="Loại chứng từ">${B.requiredDocs(f.treatment).map(t=>`<button class="doc-tab ${docType===t?'active':''}" role="tab" aria-selected="${docType===t}" data-doc="${t}">${types[t]}</button>`).join('')}</div><div class="viewer-toolbar"><select id="file-select" aria-label="Chọn trang chứng từ"></select><div class="viewer-tools"><button id="zoom-out" aria-label="Thu nhỏ">−</button><span id="zoom-label">${zoom}%</span><button id="zoom-in" aria-label="Phóng to">+</button><button id="rotate" aria-label="Xoay ảnh">↻</button><button id="fit" aria-label="Khôi phục kích thước">⛶</button><button id="download-file" aria-label="Tải chứng từ">↓</button></div></div><div class="document-stage" id="document-stage"></div><div class="doc-foot"><span>Giữ nguyên tệp khách hàng đã gửi</span><span id="file-size"></span></div></section><section class="panel review-panel" aria-label="Thẩm định hồ sơ"><div class="detail-tabs" role="tablist" aria-label="Thông tin hồ sơ">${[['overview','Tổng quan'],['matching','Đối chiếu dữ liệu'],['ocr','Kết quả OCR'],['history','Lịch sử']].map(([id,label])=>`<button class="${detailTab===id?'active':''}" data-detail-tab="${id}" role="tab" aria-selected="${detailTab===id}">${label}</button>`).join('')}</div><div class="detail-body" id="detail-body"></div><div id="detail-actions"></div></section></div>`;
  bindPreview();syncHeader();renderDetailBody();renderActions();loadViewer();renderSettlement();
  $$('[data-detail-tab]').forEach(b=>b.onclick=()=>{detailTab=b.dataset.detailTab;$$('[data-detail-tab]').forEach(x=>{x.classList.toggle('active',x===b);x.setAttribute('aria-selected',String(x===b));});renderDetailBody();});
  $$('[data-doc]').forEach(b=>b.onclick=()=>{docType=b.dataset.doc;docIndex=0;zoom=100;rotation=0;$$('[data-doc]').forEach(x=>{x.classList.toggle('active',x===b);x.setAttribute('aria-selected',String(x===b));});loadViewer();if(detailTab==='ocr')renderDetailBody();});
  $('#zoom-in').onclick=()=>{zoom=Math.min(250,zoom+25);transformImage();};$('#zoom-out').onclick=()=>{zoom=Math.max(50,zoom-25);transformImage();};
  $('#rotate').onclick=()=>{rotation=(rotation+90)%360;transformImage();};$('#fit').onclick=()=>{zoom=100;rotation=0;transformImage();};
  $('#refresh-detail').onclick=async()=>{if(preview)return toast('Đây là dữ liệu minh họa.');const id=selected.id;await refresh();if(selected?.id===id)await openDetail(id,true);};
  $('#download-file').onclick=downloadCurrent;
  $('#start-ocr').onclick=startOcr; $('#evaluate-rules').onclick=evaluateRules;
 }
 function info(items){return '<dl class="info-grid">'+items.map(([label,value,wide])=>`<div class="${wide?'wide':''}"><dt>${esc(label)}</dt><dd>${esc(value||'—')}</dd></div>`).join('')+'</dl>';}
 function ruleLabel(r){return r.RuleCode==='R4_3_EVENT_DATE'&&r.Outcome==='FAIL'?'Ngày khai báo không khớp ngày trên chứng từ':r.RuleName;}
 function renderOverviewRules(){
  if(!detail.checks.length)return '';
  const passed=detail.checks.filter(r=>r.Outcome==='PASS');
  const skipped=detail.checks.filter(r=>r.Outcome==='NOT_APPLICABLE');
  const issues=detail.checks.filter(r=>!['PASS','NOT_APPLICABLE'].includes(r.Outcome));
  const items=rules=>rules.map(r=>`<div class="check-item"><span class="check-mark ${['PASS','NOT_APPLICABLE'].includes(r.Outcome)?'':'unknown'}">${r.Outcome==='PASS'?'✓':r.Outcome==='NOT_APPLICABLE'?'—':'!'}</span><div><strong>${esc(ruleLabel(r))} · ${esc(({PASS:'Đạt',FAIL:'Vi phạm',UNKNOWN:'Chưa đủ dữ liệu',NOT_APPLICABLE:'Không áp dụng',ERROR:'Lỗi kiểm tra'})[r.Outcome]||r.Outcome)}</strong><p>${esc(r.Details)}</p></div></div>`).join('');
  return '<section class="overview-rules" aria-label="Kết quả quy tắc"><div class="section-label">KẾT QUẢ QUY TẮC</div>'+
   (issues.length?'<div class="rules-issues"><h3>'+issues.length+' rules chưa đạt</h3>'+items(issues)+'</div>':'')+
   (passed.length?'<details class="rules-fold"><summary>Đã đạt '+passed.length+' rules — <span class="rules-show">Xem chi tiết</span><span class="rules-hide">Thu gọn</span></summary>'+items(passed)+'</details>':'')+
   (skipped.length?'<details class="rules-fold rules-skipped"><summary>Không áp dụng '+skipped.length+' rules — <span class="rules-show">Xem chi tiết</span><span class="rules-hide">Thu gọn</span></summary>'+items(skipped)+'</details>':'')+
   '</section><hr class="thin-line">';
 }

 const fraudNames={F1_SHARED_ACCOUNT:'Tài khoản nhận tiền dùng chung',F2_HOSPITAL_SPIKE:'Cơ sở y tế tăng hồ sơ đột biến',F3_RIGHT_AFTER_WAITING:'Điều trị ngay sau thời gian chờ',F4_FREQUENT_CLAIMS:'Nộp hồ sơ dày đặc',F5_QR_MISMATCH:'Chữ in khác mã QR hóa đơn'};
 function scoreMeter(score,threshold=.65){
  if(score==null)return '';
  const pct=Math.round(score*100),mark=Math.round(threshold*100);
  return `<div class="ml-meter" role="img" aria-label="Điểm bất thường ${score.toFixed(2)} trên thang 0–1, ngưỡng ${threshold}"><div class="ml-track"><span class="ml-fill ${score>=threshold?'hot':''}" style="width:${pct}%"></span><i style="left:${mark}%" title="Ngưỡng ${threshold}"></i></div><small>${score.toFixed(2)} · ngưỡng ${threshold}</small></div>`;
 }
 function renderFraud(){
  const f=detail.fraud;
  if(preview)return '';
  if(!f)return '<div class="section-label">CẢNH BÁO TRỤC LỢI</div><p class="muted">Chưa tải được cảnh báo trục lợi.</p><hr class="thin-line">';
  const a=f.anomaly,signals=f.signals||[];
  const items=signals.map(s=>`<div class="check-item"><span class="check-mark unknown">!</span><div><strong>${esc(fraudNames[s.code]||s.code)} · Luật ${esc(s.code.slice(0,2))}</strong><p>${esc(s.reason)}</p></div></div>`).join('');
  const ml=a&&a.score!=null?`<div class="check-item"><span class="check-mark ${a.anomalous?'unknown':''}">${a.anomalous?'!':'✓'}</span><div><strong>Học máy (Isolation Forest) · ${a.anomalous?'Bất thường so với danh mục':'Trong vùng bình thường'}</strong>${scoreMeter(a.score,f.model?.threshold)}${a.topFactors?.length?'<p>Yếu tố lệch nhiều nhất: '+a.topFactors.map(t=>esc(t.text||t.label)).join('; ')+'.</p>':''}</div></div>`:
   `<div class="check-item"><span class="check-mark">—</span><div><strong>Học máy (Isolation Forest)</strong><p>${esc(a?.note||'Chưa đủ dữ liệu để chấm điểm.')}</p></div></div>`;
  const ok=!signals.length&&!(a&&a.anomalous);
  return `<section class="fraud-block ${ok?'':'warn'}" aria-label="Cảnh báo trục lợi"><div class="section-label">CẢNH BÁO TRỤC LỢI · LUẬT F1–F5 + HỌC MÁY</div>`+
   (ok?`<p class="fraud-ok">Không có dấu hiệu bất thường khi so với ${f.portfolioSize} hồ sơ trong hệ thống.</p>`:`<p class="fraud-note">Cảnh báo chỉ để ưu tiên thẩm định, không tự kết luận gian lận.</p>`)+items+ml+'</section><hr class="thin-line">';
 }
 function renderDetailBody(){
  const c=selected,f=c.portalForm,p=detail.policy||{},area=$('#detail-body');
  if(detailTab==='ocr'){renderOcrResult(area);return;}
  if(detailTab==='matching'){
   const fields=[['Họ tên','PATIENT_NAME',c.name,p.InsuredName],['Mã định danh','IDENTITY_NUMBER',f.identity,p.IdentityNumber],['Số hợp đồng','POLICY_NUMBER',c.policy,p.PolicyNumber],['Ngày khám / nhập viện','MEDICAL_DATE',date(f.visitDate||f.admissionDate),date(p.EffectiveDate)+' – '+date(p.ExpiryDate)],['Cơ sở y tế','HOSPITAL_NAME',f.hospital,null],['Mã ICD-10','ICD10_CODE','Chẩn đoán dạng văn bản',null],['Số hóa đơn','INVOICE_NUMBER','Không khai báo',null],['Ngày hóa đơn','INVOICE_DATE','Không khai báo',null],['Mã số thuế','SELLER_TAX_CODE','Không khai báo',null],['Tổng tiền hóa đơn','TOTAL_AMOUNT','Không khai báo',null]];
   area.innerHTML='<table class="comparison"><thead><tr><th>TRƯỜNG</th><th>KHÁCH KHAI BÁO</th><th>OCR CHỨNG TỪ</th><th>HỢP ĐỒNG</th></tr></thead><tbody>'+fields.map(([label,code,declared,contract])=>{const values=detail.extractions.filter(e=>e.FieldCode===code);return `<tr><td>${label}</td><td>${esc(declared)}</td><td>${values.length?values.map(e=>'<span class="'+(['MISSING','INVALID'].includes(e.ValueStatus)?'ocr-needs-review':'')+'">'+esc(e.NormalizedValue||'Chưa đọc được')+'</span><small>'+esc(types[e.DocumentTypeCode])+(e.PageNumber?' · Trang '+e.PageNumber:'')+(['MISSING','INVALID'].includes(e.ValueStatus)?' · Cần rà soát':'')+'</small>').join('<br>'):'<span class="muted">Chưa có OCR</span>'}</td><td>${esc(contract||'Không có trường tương ứng')}</td></tr>`;}).join('')+'</tbody></table>'+
    (detail.comparisons.length?'<hr class="thin-line"><div class="section-label">KẾT QUẢ ĐỐI CHIẾU ĐÃ LƯU</div>'+detail.comparisons.map(r=>`<div class="check-item"><span class="check-mark ${r.ResultCode==='MATCH'?'':'unknown'}">${r.ResultCode==='MATCH'?'✓':'!'}</span><div><strong>${esc(r.FieldCode)} · ${esc(r.ResultCode)}</strong>${r.Explanation&&!/^Đối chiếu theo bộ quy tắc .*; không dùng điểm tin cậy OCR\.$/.test(r.Explanation)?'<p>'+esc(r.Explanation)+'</p>':''}</div></div>`).join(''):'');return;
  }
  if(detailTab==='history'){
   const events={STAFF_APPROVED_CONDITIONS:'Nhân viên phê duyệt điều kiện',STAFF_REJECTED:'Nhân viên từ chối hồ sơ',OCR_COMPLETED:'Hoàn thành tác vụ đọc chứng từ OCR',RULES_EVALUATED:'Đã đối chiếu theo bộ quy tắc',RULES_FAILED:'Chưa hoàn tất đối chiếu quy tắc',CUSTOMER_SUBMITTED:'Khách hàng gửi hồ sơ',CUSTOMER_RESUBMITTED:'Khách hàng gửi bổ sung',STAFF_REQUESTED_INFO:'Nhân viên yêu cầu bổ sung chứng từ',PREVIEW:'Sự kiện minh họa'};
   area.innerHTML='<div class="section-label">NHẬT KÝ XỬ LÝ</div><ol class="timeline">'+(detail.events.length?detail.events.map(e=>{let note='';try{note=JSON.parse(e.DetailsJson||'{}').note||'';}catch{}return `<li class="event"><strong>${esc(events[e.EventType]||e.EventType)}</strong><small>${time(e.OccurredAt)} · ${esc(e.ActorName||'Hệ thống')}</small>${note?'<p>'+esc(note)+'</p>':''}</li>`;}).join(''):'<li class="event"><strong>Chưa có nhật ký xử lý.</strong></li>')+'</ol><hr class="thin-line"><div class="section-label">CÁC LẦN GỬI HỒ SƠ</div>'+detail.submissions.map(s=>`<div class="check-item"><span class="check-mark">${s.SubmissionNo}</span><div><strong>${s.SubmissionNo===1?'Gửi hồ sơ lần đầu':'Gửi bổ sung lần '+(s.SubmissionNo-1)}</strong><p>${time(s.SubmittedAt)} · Phiên bản ${s.DataVersion}</p></div></div>`).join('');return;
  }
  const evaluationInfo=detail.evaluation?parseJson(detail.evaluation.InputSnapshotJson):{};
  const automatic=evaluationInfo.mode==='AUTOMATED_RULES';
  area.innerHTML=renderOverviewRules()+renderFraud()+'<div class="section-label">THÔNG TIN NGƯỜI ĐƯỢC BẢO HIỂM</div>'+
   info([['Họ và tên',c.name],['Ngày sinh',date(p.DateOfBirth)],['Mã thành viên',f.member],['Mã định danh',f.identity],['Số hợp đồng',c.policy],['Hiệu lực hợp đồng',date(p.EffectiveDate)+' – '+date(p.ExpiryDate)],['Trạng thái tại sự kiện',({ACTIVE:'Có hiệu lực',SUSPENDED:'Tạm ngưng',EXPIRED:'Hết hiệu lực',CANCELLED:'Đã hủy'})[p.StatusAtEvent]||'Chưa xác định']])+
   '<hr class="thin-line"><div class="section-label">SỰ KIỆN Y TẾ</div>'+info([['Loại điều trị',f.treatment==='INPATIENT'?'Nội trú':'Ngoại trú'],['Ngày khám / nhập viện',date(f.visitDate||f.admissionDate)],...(f.treatment==='INPATIENT'?[['Ngày xuất viện',date(f.dischargeDate)]]:[]),['Cơ sở y tế',f.hospital,true],['Tỉnh / Thành phố',f.province],['Chẩn đoán khai báo',f.diagnosis,true]])+
   '<hr class="thin-line"><div class="section-label">BỘ CHỨNG TỪ</div><ul class="checklist">'+B.requiredDocs(f.treatment).map(t=>{const n=c.portalFiles.filter(x=>x.category===t).length;return `<li class="check-item"><span class="check-mark ${n?'':'unknown'}">${n?'✓':'!'}</span><div><strong>${types[t]}</strong><p>${n?n+' tệp đã tải lên · '+(automatic?'Xem kết quả Rule 4.3':'Chưa đối chiếu quy tắc'):'Chưa có tệp đính kèm'}</p></div></li>`;}).join('')+'</ul>'+
   (detail.healthDeclarations.length?'<hr class="thin-line"><div class="section-label">KHAI BÁO SỨC KHỎE ĐÃ LƯU</div>'+detail.healthDeclarations.map(h=>`<div class="check-item"><div><strong>${esc(h.DiseaseCode)}</strong><p>${esc(h.DeclarationText)} · ${date(h.DeclaredOn)}</p></div></div>`).join(''):'')+
   (c.workflowStatus==='PENDING_INFO'?'<hr class="thin-line"><div class="section-label">YÊU CẦU ĐANG GỬI KHÁCH HÀNG</div>'+`<div class="callout blue"><strong>Đang chờ khách hàng bổ sung</strong>${esc(c.decision?.note||'Khách hàng sẽ nhận thông báo tại cổng khách hàng.').replaceAll('\n','<br>')}</div>`:'')+
   '<hr class="thin-line"><div class="section-label">TÀI KHOẢN THỤ HƯỞNG</div>'+info([['Chủ tài khoản',f.payee],['Ngân hàng',f.bank],['Số tài khoản',f.bankAccount,true]]);
 }

 function renderSettlement(){
  const editable=selected.workflowStatus==='PAYMENT_SETTLEMENT';
  const readonly=!editable&&(selected.partiallyPaid||selected.workflowStatus==='PAID'||!!detail.settlement);
  if(!editable&&!readonly)return;
  const id=selected.id,token=loadToken;
  $('#detail-actions').closest('.workspace').insertAdjacentHTML('afterend',
   '<section class="panel line-settlement'+(readonly?' readonly':'')+'" aria-labelledby="line-settlement-title"><h2 id="line-settlement-title">Chi trả theo dòng chi phí'+(readonly?' <span class="pill gray">Chỉ xem</span>':'')+'</h2><div id="settlement-content" aria-live="polite"></div></section>');
  const area=$('#settlement-content');
  if(preview){area.textContent='Mở hồ sơ trong hàng đợi SQL để đối chiếu và xác nhận các dòng chi phí.';return;}
  const current=()=>token===loadToken&&area.isConnected&&selected?.id===id;
  const load=async()=>{
   area.textContent='Đang tải bảng dòng chi phí…';
   try{
    const state=await B.settlementLines(id);
    if(current())showSettlement(area,id,state,load,readonly);
   }catch(e){
    if(!current())return;
    area.innerHTML='<p role="alert">'+esc(e.message)+'</p><button class="btn small" type="button">Thử lại</button>';
    area.querySelector('button').onclick=load;
   }
  };
  load();
 }
 const lineCategories={COVERED:'Được bảo hiểm',EXCLUDED:'Loại trừ',UNCERTAIN:'Nghi vấn'};
 const lineMoneyFormat=new Intl.NumberFormat('vi-VN',{useGrouping:'always',maximumFractionDigits:2});
 function lineMoneyCell(name,label,value,step){
  const formatted=value==null||value===''?'':lineMoneyFormat.format(value);
  return `<td><div class="line-money"><input name="${name}" type="number" min="0" step="${step}" aria-label="${label}" value="${esc(value)}"><span aria-hidden="true">${esc(formatted)}</span></div></td>`;
 }
 function showSettlement(area,id,state,reload,readonly=false){
  const {benefit}=state;
  const pendingMax=Math.max(0,(benefit.potentialBenefit??benefit.benefit??0)-(state.paidSoFar??0));
  const lastTile=readonly?(selected.workflowStatus==='PAID'?['Trạng thái','Đã hoàn tất chi trả']:['Đang chờ tối đa',amount(pendingMax)]):['Đợt này',amount(benefit.trancheAmount)];
  const totals=[['Chi phí được bảo hiểm',amount(benefit.coveredCost)],['Loại trừ',amount(benefit.excludedCost)],
   ['Nghi vấn',amount(benefit.disputedCost)],['Đồng chi trả',state.coPayPercent==null?'—':state.coPayPercent+'%'],
   ['Trần mỗi lần',amount(state.perVisitLimit)],['Trần năm còn lại',amount(state.annualRemaining)],
   ['Quyền lợi',amount(benefit.benefit)],['Đã trả',amount(state.paidSoFar)],lastTile];
  if(readonly){
   area.innerHTML=info(totals)+'<p>Tổng hóa đơn '+amount(state.invoiceTotal)+
    (benefit.flags.includes('ROUNDING')?' · ROUNDING · Cơ sở tính '+amount(benefit.calculationBase):'')+'</p>'+
    '<div class="table-scroll"><table><thead><tr>'+
    ['Mô tả','SL','Đơn giá','Thành tiền','Gợi ý','Phân loại','Lý do','Xác nhận'].map(label=>'<th scope="col">'+label+'</th>').join('')+
    '</tr></thead><tbody>'+state.lines.map(line=>`<tr class="${line.locked?'line-locked':''}"><td>${esc(line.description)}</td><td>${esc(line.quantity??'—')}</td><td>${amount(line.unitPrice)}</td><td>${amount(line.lineAmount)}</td><td>${esc(lineCategories[line.suggestedCategory]||'—')}</td><td>${esc(lineCategories[line.category]||'—')}</td><td>${esc(line.reason||'—')}</td><td>${line.locked?'Quyết định đợt 1 đã khóa':line.confirmedAt?'Đã xác nhận · '+time(line.confirmedAt,true):'Chưa xác nhận'}</td></tr>`).join('')+'</tbody></table></div>';
   return;
  }
  area.innerHTML=info(totals)+'<p>Tổng hóa đơn '+amount(state.invoiceTotal)+
   (benefit.flags.includes('ROUNDING')?' · ROUNDING · Cơ sở tính '+amount(benefit.calculationBase):'')+'</p>'+
   (benefit.reasons.length?'<ul class="settlement-errors">'+benefit.reasons.map(reason=>'<li>'+esc(reason)+'</li>').join('')+'</ul>':'')+
   (state.reviewNotes?.length?'<ul>'+state.reviewNotes.map(note=>'<li>'+esc(note)+'</li>').join('')+'</ul>':'')+
   '<form id="line-form"><div class="table-scroll"><table><thead><tr>'+
   ['Mô tả','SL','Đơn giá','Thành tiền','Gợi ý','Phân loại','Lý do','Xác nhận','Thao tác'].map(label=>'<th scope="col">'+label+'</th>').join('')+
   '</tr></thead><tbody></tbody></table></div><div class="section-actions"><button class="btn" id="add-line" type="button">Thêm dòng</button>'+
   '<button class="btn" id="confirm-lines" type="submit">Xác nhận dòng</button>'+
   [1,2].map(no=>'<button class="btn primary" data-pay="'+no+'" type="button">Chi trả đợt '+no+' (mô phỏng)</button>').join('')+
   '</div><p class="dialog-error" id="line-error" role="alert"></p></form>';
  const form=area.querySelector('form'),rows=form.querySelector('tbody'),error=form.querySelector('#line-error');
  const payButtons=[...form.querySelectorAll('[data-pay]')];
  const payReady=()=>payButtons.forEach(button=>button.disabled=posting||dirty||!state.canPay||Number(button.dataset.pay)!==state.trancheNo);
  const pendingLines=new Set(),removedLines=[];
  let dirty=false,lastSave=null,nextLine=Math.max(0,...state.lines.map(line=>line.lineNo))+1;
  function addLine(line,isNew=false){
   const row=rows.insertRow();
   row.dataset.lineNo=line.lineNo;
   row.dataset.isNew=String(isNew);
   const label=text=>esc(text+' dòng '+line.lineNo);
   // Lines already paid in tranche 1 are read-only; the server refuses any change to them.
   if(line.locked){
    row.classList.add('line-locked');
    row.innerHTML=`<td>${esc(line.description)}</td><td>${esc(line.quantity)}</td><td>${amount(line.unitPrice)}</td><td>${amount(line.lineAmount)}</td>
     <td>${esc(lineCategories[line.suggestedCategory]||'—')}</td><td>${esc(lineCategories[line.category]||'—')}</td><td>${esc(line.reason)}</td>
     <td>Quyết định đợt 1 đã khóa</td><td>—</td>`;
    return row;
   }
   row.innerHTML=`<td><input name="description" maxlength="1000" aria-label="${label('Mô tả')}" title="${esc(line.description)}" value="${esc(line.description)}"></td>
    <td><input name="quantity" type="number" min="0" step="0.0001" aria-label="${label('Số lượng')}" value="${esc(line.quantity)}"></td>
    ${lineMoneyCell('unitPrice',label('Đơn giá'),line.unitPrice,'0.01')}
    ${lineMoneyCell('lineAmount',label('Thành tiền'),line.lineAmount,'1')}
    <td>${esc(lineCategories[line.suggestedCategory]||'—')}</td>
    <td><select name="category" aria-label="${label('Phân loại')}">${Object.entries(lineCategories).map(([key,value])=>
     '<option value="'+key+'" '+(line.category===key?'selected':'')+'>'+value+'</option>').join('')}</select></td>
    <td><input name="reason" maxlength="1000" aria-label="${label('Lý do')}" title="${esc(line.reason)}" value="${esc(line.reason)}"></td>
    <td data-line-status>${line.confirmedAt?'Đã xác nhận · '+time(line.confirmedAt,true):'Chưa xác nhận'}</td>
    <td><button class="btn small" type="button" aria-label="${label('Xóa')}">Xóa</button></td>`;
   row.querySelector('button').onclick=()=>{
    if(posting)return;
    if(!isNew)removedLines.push({lineNo:line.lineNo,remove:true});
    pendingLines.delete(row);row.remove();dirty=removedLines.length>0||pendingLines.size>0;payReady();
   };
   if(!line.confirmedAt)pendingLines.add(row);
   return row;
  }
  state.lines.forEach(line=>addLine(line));
  form.addEventListener('input',event=>{
   const input=event.target,row=input.closest('tr');if(!row)return;
   if(input.parentElement.classList.contains('line-money'))
    input.nextElementSibling.textContent=input.value===''?'':lineMoneyFormat.format(input.value);
   pendingLines.add(row);row.querySelector('[data-line-status]').textContent='Chưa xác nhận';dirty=true;payReady();
  });
  form.querySelector('#add-line').onclick=()=>{
   if(posting)return;
   const row=addLine({lineNo:nextLine++,category:'UNCERTAIN'},true);
   row.querySelector('input').focus();dirty=true;payReady();
  };
  form.onsubmit=async event=>{
   event.preventDefault();
   if(posting)return;
   const lines=[...pendingLines].map(row=>{
    const values=Object.fromEntries([...row.querySelectorAll('input,select')].map(input=>[input.name,input.value.trim()]));
    const number=key=>values[key]===''?null:Number(values[key]);
    return {...values,lineNo:row.dataset.isNew==='true'?null:Number(row.dataset.lineNo),
     quantity:number('quantity'),unitPrice:number('unitPrice'),lineAmount:number('lineAmount')};
   });
   if(!lines.length&&!removedLines.length){error.textContent='Chưa có dòng cần xác nhận.';return;}
   if(lines.some(line=>!line.description&&line.category!=='UNCERTAIN'||line.lineAmount==null||!line.reason)){
    error.textContent='Kiểm tra mô tả, thành tiền và lý do cho các dòng cần xác nhận.';return;
   }
   lines.push(...removedLines);
   const signature=JSON.stringify(lines);
   if(lastSave?.signature!==signature)lastSave={signature,requestId:crypto.randomUUID()};
   posting=true;payReady();form.querySelector('#confirm-lines').disabled=true;error.textContent='';
   try{
    await B.confirmLines(id,{version:state.version,rowVersion:state.rowVersion,requestId:lastSave.requestId,lines});
    toast('Đã xác nhận các dòng chi phí.');
    posting=false;
    await reload();
   }catch(e){error.textContent=e.message;}
   finally{posting=false;form.querySelector('#confirm-lines').disabled=false;payReady();}
  };
  payButtons.forEach(button=>{
   button.onclick=()=>openTranche(id,state,Number(button.dataset.pay));
  });
  payReady();
 }
 function openTranche(id,state,no){
  const dlg=$('#staff-dialog'),amountNow=state.benefit.trancheAmount;
  const supplement=no===1&&state.benefit.disputedCost>0;
  dlg.innerHTML=`<form id="tranche-form"><div class="dialog-head"><h2 id="dialog-title">Chi trả đợt ${no} (mô phỏng)</h2>
   <button type="button" class="close" aria-label="Đóng">×</button></div><div class="dialog-body">
   <p><strong>Không phát sinh chuyển tiền thực tế</strong></p>
   <p>${amountNow===0?'Khép hồ sơ với số tiền đợt này bằng 0 ₫.':'Số tiền dự kiến đợt này '+amount(amountNow)}</p>
   <label class="field-label" for="tranche-note">Ghi chú chi trả</label><textarea id="tranche-note" maxlength="1400" required></textarea>
   ${supplement?'<label class="confirm-check"><input type="checkbox" id="tranche-request" checked> Yêu cầu bổ sung cho các dòng nghi vấn</label>'+
   '<label class="field-label" for="tranche-message">Lời nhắn bổ sung (tùy chọn)</label><textarea id="tranche-message" maxlength="900"></textarea>':''}
   <p class="dialog-error" id="tranche-error" role="alert"></p></div><div class="dialog-actions">
   <button type="button" class="btn" id="cancel-tranche">Hủy</button><button type="submit" class="btn primary" id="save-tranche">Xác nhận</button></div></form>`;
  dlg.showModal();
  const close=()=>{if(!posting)dlg.close();};
  dlg.querySelector('.close').onclick=close;$('#cancel-tranche').onclick=close;
  dlg.oncancel=event=>{if(posting)event.preventDefault();};
  let lastRequest=null;
  $('#tranche-form').onsubmit=async event=>{
   event.preventDefault();if(posting)return;
   const note=$('#tranche-note').value.trim();
   if(!note){$('#tranche-error').textContent='Nhập ghi chú chi trả.';return;}
   const requestInfoForDisputed=$('#tranche-request')?.checked===true;
   const payload={trancheNo:no,version:state.version,rowVersion:state.rowVersion,note,requestInfoForDisputed,
    supplementMessage:requestInfoForDisputed?$('#tranche-message').value.trim():''};
   const signature=JSON.stringify(payload);
   if(lastRequest?.signature!==signature)lastRequest={signature,requestId:crypto.randomUUID()};
   posting=true;$('#save-tranche').disabled=true;$('#tranche-error').textContent='';
   try{
    const result=await B.payTranche(id,{...payload,requestId:lastRequest.requestId});
    dlg.close();toast(result.amount===0?'Đã khép hồ sơ.':'Đã ghi nhận chi trả mô phỏng '+amount(result.amount)+'.');
    await B.refresh();
   }catch(e){if(dlg.open)$('#tranche-error').textContent=e.message;else toast(e.message);}
   finally{posting=false;$('#save-tranche').disabled=false;}
  };
 }

 async function evaluateRules(){
  const button=$('#evaluate-rules'),id=selected.id;button.disabled=true;button.textContent='Đang đối chiếu…';
  try{await B.evaluate(id);detailTab='overview';await B.refresh();await openDetail(id,true);toast('Đã lưu kết quả đối chiếu theo bộ quy tắc.');}
  catch(e){toast(e.message);if(button.isConnected){button.disabled=false;button.textContent='Đối chiếu quy tắc';}}
 }
 function ocrProgress(job){
  if(!job)return 'Chưa có tác vụ OCR.';
  const label={QUEUED:'Đang chờ đọc',RUNNING:'Đang đọc chứng từ',SUCCEEDED:'Đã đọc xong',PARTIAL:'Một số tệp cần kiểm tra',FAILED:'Chưa đọc được',OBSOLETE:'Kết quả từ phiên bản cũ'};
  return (label[job.StatusCode]||job.StatusCode)+' · '+job.ProcessedFiles+'/'+job.FileCount+' tệp';
 }
 const ocrFieldNames={PATIENT_NAME:'Họ tên bệnh nhân',IDENTITY_NUMBER:'Mã định danh',MEDICAL_DATE:'Ngày khám',INVOICE_DATE:'Ngày hóa đơn',PRESCRIPTION_DATE:'Ngày kê đơn',ADMISSION_DATE:'Ngày nhập viện',DISCHARGE_DATE:'Ngày xuất viện',ICD10_CODE:'Mã ICD-10',DIAGNOSIS_TEXT:'Chẩn đoán',INVOICE_NUMBER:'Số hóa đơn',TEMPLATE_NUMBER:'Mẫu số',SERIES:'Ký hiệu',SELLER_NAME:'Cơ sở y tế / bên bán',SELLER_TAX_CODE:'Mã số thuế',LOOKUP_CODE:'Mã tra cứu',TOTAL_AMOUNT:'Tổng tiền',POLICY_NUMBER:'Số hợp đồng',MEMBER_NUMBER:'Mã thành viên'};


 const qrLabels={SELLER_TAX_CODE:'Mã số thuế',TEMPLATE_NUMBER:'Mẫu số',SERIES:'Ký hiệu',INVOICE_NUMBER:'Số hóa đơn',INVOICE_DATE:'Ngày hóa đơn',TOTAL_AMOUNT:'Tổng tiền',LOOKUP_CODE:'Mã tra cứu'};
 function qrBox(run){
  const qr=parseJson(run.Qr,null);
  if(!qr||run.DocumentTypeCode!=='INVOICE')return '';
  if(!qr.found)return '<div class="qr-box muted-box"><strong>Mã QR hóa đơn: không tìm thấy</strong><small>Chỉ dùng kết quả OCR. Nếu là hóa đơn điện tử, có thể yêu cầu khách nộp file XML tải từ trang tra cứu để đọc chính xác.</small></div>';
  if(!qr.recognized){
   const link=(qr.links||[])[0];
   if(link&&/^https?:\/\//i.test(link.url))return `<div class="qr-box muted-box"><strong>Mã QR là đường link tra cứu tới ${esc(link.domain)}</strong><small>Mã không chứa dữ liệu hóa đơn; trang có thể yêu cầu đăng nhập bằng mã hồ sơ/số điện thoại của khách. Hệ thống không tự mở. Kiểm tra tên miền trước khi mở; có thể yêu cầu khách nộp file XML hóa đơn từ trang này.</small><a class="btn small" href="${esc(link.url)}" target="_blank" rel="noopener noreferrer nofollow">Mở ${esc(link.domain)} ↗</a></div>`;
   return '<div class="qr-box muted-box"><strong>Có mã QR nhưng không phải dữ liệu hóa đơn</strong><small>'+esc((qr.payloads||[])[0]||'')+'</small></div>';
  }
  const fmt=(c,v)=>c==='TOTAL_AMOUNT'?amount(v):c==='INVOICE_DATE'?date(v):v;
  const bad=qr.mismatched||[],keys=['SELLER_TAX_CODE','TEMPLATE_NUMBER','SERIES','INVOICE_NUMBER'];
  const fromQr=keys.filter(k=>(qr.matched||[]).includes(k)||(qr.filled||[]).includes(k)||bad.some(m=>m.code===k));
  return `<div class="qr-box ${bad.length?'bad':''}"><strong>Mã QR hóa đơn · khớp ${qr.matched.length} trường${qr.filled.length?' · bổ sung '+qr.filled.length+' trường OCR thiếu':''}${bad.length?' · lệch '+bad.length+' trường':''}</strong>`+
   (bad.length?'<ul>'+bad.map(m=>`<li><b>${esc(m.label)}</b>: chữ in ${esc(fmt(m.code,m.printed))} · trong mã QR ${esc(fmt(m.code,m.qr))} · <i>${m.kept==='PRINTED'?'giữ số in, API thuế đối chiếu (Rule 4.2)':'dùng giá trị QR'}</i></li>`).join('')+'</ul><small>Chữ in khác mã: OCR đọc sai hoặc chứng từ đã bị sửa, cần xem ảnh gốc.</small>':
   `<small>${Object.entries(qr.fields||{}).map(([c,v])=>esc(qrLabels[c]||c)+': '+esc(fmt(c,v))).join(' · ')}</small>`)+
   (fromQr.length===4?'<small>Bốn khóa tra cứu API thuế (mã số thuế, mẫu số, ký hiệu, số hóa đơn) lấy từ mã QR, không phụ thuộc OCR.</small>':'')+'</div>';
 }
 function aiBox(run){
  const ai=parseJson(run.Ai);
  if(!ai||!ai.engine)return '';
  const changes=(ai.changes||[]).slice(0,12);
  return `<div class="ai-box"><strong>AI ${esc(ai.engine)} · đã khôi phục dấu tiếng Việt cho ${ai.changedWords||0} từ</strong><small>Chạy cục bộ ${esc(ai.seconds)} giây · chỉ sửa dấu, không đổi chữ số hay ký tự gốc</small>${changes.length?'<div class="ai-changes">'+changes.map(c=>'<span><del>'+esc(c.from)+'</del> → <ins>'+esc(c.to)+'</ins></span>').join('')+'</div>':''}</div>`;
 }
 function renderOcrResult(area){
  const allRuns=detail.extractionRuns||[],job=detail.ocrJob,group=selected.portalFiles.filter(f=>f.category===docType),meta=group[Math.min(docIndex,group.length-1)];
  const runs=meta?allRuns.filter(r=>r.DocumentFileId===meta.documentFileId||(!meta.documentFileId&&r.OriginalFileName===meta.name&&r.DocumentTypeCode===meta.category)):allRuns;
  area.innerHTML=
   (job?.ErrorMessage?'<div class="callout">'+esc(job.ErrorMessage)+'</div>':'')+
   (!runs.length?'<div class="empty"><h3>Chưa có kết quả trích xuất</h3><p>Bấm “Đọc chứng từ OCR” để đọc bộ chứng từ hiện tại. Hồ sơ mới cũng được tự động đưa vào hàng đợi OCR.</p></div>':
   runs.map(run=>{
    const order=Object.keys(ocrFieldNames),values=detail.extractions.filter(v=>v.DocumentFileId===run.DocumentFileId).sort((a,b)=>order.indexOf(a.FieldCode)-order.indexOf(b.FieldCode));
    const rawWarnings=parseJson(run.Warnings,[]);
    const warnings=(Array.isArray(rawWarnings)?rawWarnings:[]).filter(w=>!['LOW_OCR_CONFIDENCE','FIELDS_REQUIRE_REVIEW','POSSIBLE_BLUR','LOW_RESOLUTION'].includes(w)),warningNames={POSSIBLE_BLUR:'Ảnh có thể bị mờ',LOW_RESOLUTION:'Độ phân giải thấp',LOW_OCR_CONFIDENCE:'OCR chưa chắc chắn',TOO_LITTLE_TEXT:'Không đọc được đủ chữ',QR_MISMATCH:'Chữ in khác mã QR',FIELDS_REQUIRE_REVIEW:'Có trường cần rà soát',LINE_ITEMS_TOTAL_MISMATCH:'Tổng các dòng chi phí lệch tổng tiền trên chứng từ'};
    return '<section class="ocr-file"><h3>'+esc(run.OriginalFileName)+'</h3><p class="subtitle">'+esc(run.EngineType)+' · '+(run.StatusCode==='SUCCEEDED'?'Đã đọc':run.StatusCode==='FAILED'?'Đọc thất bại':'Đang đọc')+(run.PageCount?' · '+esc(run.PageCount)+' trang':'')+(run.ConfidenceScore!=null?' · Điểm engine: '+Number(run.ConfidenceScore).toFixed(1)+'/100':'')+'</p>'+
     (run.ErrorMessage?'<p class="ocr-needs-review">'+esc(run.ErrorMessage)+'</p>':'')+
     qrBox(run)+aiBox(run)+
     (Array.isArray(warnings)&&warnings.length?'<div class="ocr-warnings">'+warnings.map(w=>'<span class="pill amber">'+esc(warningNames[w]||w)+'</span>').join(' ')+'</div>':'')+
     (values.length?'<table class="comparison ocr-fields"><thead><tr><th>TRƯỜNG TRÍCH XUẤT</th><th>GIÁ TRỊ ĐỌC ĐƯỢC</th><th>TRÍCH XUẤT</th></tr></thead><tbody>'+values.map(v=>'<tr><td>'+esc(ocrFieldNames[v.FieldCode]||v.FieldCode)+(v.PageNumber?'<small>Trang '+v.PageNumber+'</small>':'')+'</td><td class="'+(['MISSING','INVALID'].includes(v.ValueStatus)?'ocr-needs-review':'')+'">'+esc(v.NormalizedValue??'Chưa đọc được')+'</td><td><small>'+({READ:'Đã đọc',LOW_CONFIDENCE:'Đã đọc',MISSING:'Thiếu dữ liệu',INVALID:'Chưa hợp lệ'})[v.ValueStatus]+(v.ConfidenceScore!=null?'<br>'+Number(v.ConfidenceScore).toFixed(1)+'/100':'')+'</small></td></tr>').join('')+'</tbody></table>':'')+
     (run.RawText?'<details class="ocr-raw"><summary>Văn bản gốc từ '+esc(run.EngineType)+'</summary><pre>'+esc(run.RawText)+'</pre>'+(run.TextLength>30000?'<p>Đang hiển thị 30.000 ký tự đầu; bản đầy đủ được lưu trong SQL.</p>':'')+'</details>':'')+'</section>';
   }).join(''));
 }
 async function startOcr(){
  if(preview)return toast('Dữ liệu minh họa không chạy OCR.');
  const id=selected.id,button=$('#start-ocr');button.disabled=true;button.textContent='Đang xếp hàng…';
  try{await B.startOcr(id,!!detail.ocrJob);detailTab='ocr';await B.refresh();await openDetail(id,true);toast('Đã xếp hàng đọc OCR. Bạn có thể tiếp tục xem chứng từ.');}
  catch(e){toast(e.message);if(button.isConnected){button.disabled=false;button.textContent='Đọc chứng từ OCR';}}
 }
 let ocrPolling=false;
 setInterval(async()=>{
  if(ocrPolling||preview||document.hidden||screen!=='detail'||!selected||!['QUEUED','RUNNING'].includes(detail?.ocrJob?.StatusCode))return;
  ocrPolling=true;const id=selected.id;
  try{
   const fresh=await B.staffDetail(id);if(screen!=='detail'||selected?.id!==id)return;detail=fresh;
   if(detailTab==='ocr'){const y=$('#detail-body').scrollTop;renderDetailBody();$('#detail-body').scrollTop=y;}
   const button=$('#start-ocr');if(button)button.textContent=ocrProgress(fresh.ocrJob);
   if(!['QUEUED','RUNNING'].includes(fresh.ocrJob?.StatusCode)){await B.refresh();await openDetail(id,true);}
  }catch(e){toast(e.message);}finally{ocrPolling=false;}
 },5000);
 function parseJson(v,fallback={}){if(v==null||v==='')return fallback;try{const p=JSON.parse(v);return p==null?fallback:p;}catch{return fallback;}}
 function decisionReadiness(){
  const busy=['QUEUED','RUNNING'].includes(detail.ocrJob?.StatusCode),evaluation=detail.evaluation;
  const ready=!preview&&!busy&&['STAFF','ASSESSOR','ADMIN'].includes(B.user.role)&&evaluation?.StatusCode==='COMPLETED'&&parseJson(evaluation.InputSnapshotJson).automatedRulesExecuted===true&&detail.checks.length>0&&!!detail.claimState?.RowVer;
  const warnings=detail.checks.filter(r=>['FAIL','UNKNOWN','ERROR'].includes(r.Outcome));
  const blocking=warnings.some(r=>['AUTO_REJECTED','PENDING_INFO'].includes(r.FailureRoute));
  return {ready,warnings,blocking};
 }
 function renderActions(){
  const c=selected,area=$('#detail-actions'),q=queueIndex(c),{ready,blocking}=decisionReadiness(),ocrBusy=['QUEUED','RUNNING'].includes(detail.ocrJob?.StatusCode);
  if(!pending(c)){area.innerHTML='<div class="action-bar done"><p class="blocked-hint">Hồ sơ đã hoàn tất. Bạn có thể xem chứng từ và lịch sử xử lý.</p></div>';return;}
  let buttons='';
  if((q===0||q===2)&&!c.partiallyPaid)buttons='<button class="btn danger" id="staff-reject" '+(ready?'':'disabled')+'>'+(q===0?'Xác nhận từ chối':'Từ chối')+'</button>';
  if(q===2)buttons+='<button class="btn primary" id="staff-approve" '+(ready&&!blocking?'':'disabled')+'>Phê duyệt điều kiện</button>';
  const hint=c.workflowStatus==='PENDING_INFO'?'Đang chờ khách hàng bổ sung hồ sơ.':q===3?'Đã duyệt điều kiện. Đối chiếu và xác nhận từng dòng chi phí bên dưới.':!ready?'Chờ OCR và đối chiếu hoàn tất để lưu quyết định.':c.partiallyPaid?'Hồ sơ đã chi trả một phần. Hãy thẩm định phần còn lại.':blocking?'Hồ sơ còn lỗi điều kiện hoặc chứng từ; chưa thể phê duyệt.':'Phê duyệt điều kiện sẽ chuyển hồ sơ sang Chờ chi trả.';
  area.innerHTML='<div class="action-bar"><p class="blocked-hint">'+hint+'</p><div class="section-actions">'+(canRequest(c)?'<button class="btn" id="request-info"'+(ocrBusy?' disabled':'')+'>Yêu cầu bổ sung</button>':'')+buttons+'</div></div>';
  if($('#request-info'))$('#request-info').onclick=openSupplement;
  if($('#staff-reject'))$('#staff-reject').onclick=()=>openDecision(c.workflowStatus==='AUTO_REJECTED'?'CONFIRM_REJECTION':'REJECT_MANUAL');
  if($('#staff-approve'))$('#staff-approve').onclick=()=>openDecision('APPROVE_CONDITIONS');
 }
 function openDecision(action){
  const {ready,warnings,blocking}=decisionReadiness(),approve=action==='APPROVE_CONDITIONS';
  if(!ready||approve&&blocking)return toast('Hãy kiểm tra kết quả đối chiếu trước khi lưu quyết định.');
  const dlg=$('#staff-dialog'),id=selected.id,version=selected.version,evaluationId=detail.evaluation.EvaluationRunId,rowVersion=detail.claimState.RowVer,requestId=crypto.randomUUID();
  const title=approve?'Phê duyệt điều kiện':'Từ chối hồ sơ',warn=approve&&warnings.length>0;
  dlg.innerHTML=`<form id="decision-form"><div class="dialog-head"><h2 id="dialog-title">${title}</h2><button type="button" class="close" aria-label="Đóng">×</button></div><div class="dialog-body"><p>Hồ sơ <strong>${esc(id)}</strong> · ${esc(selected.name)}</p><p>${approve?'Sau khi xác nhận, hồ sơ chuyển sang Chờ chi trả để xác định số tiền.':'Sau khi xác nhận, hồ sơ chuyển sang Đã từ chối và khách hàng nhận được thông báo bên dưới.'}</p>${warn?'<h3>Cảnh báo cần được kiểm tra</h3><ul>'+warnings.map(r=>'<li><strong>'+esc(ruleLabel(r))+'</strong><p>'+esc(r.Details)+'</p></li>').join('')+'</ul>':''}<label class="field-label" for="decision-reason">${approve?'Căn cứ phê duyệt':'Lý do từ chối'} <span class="muted">(bắt buộc)</span></label><textarea id="decision-reason" maxlength="1500" required placeholder="${approve?'Ghi căn cứ đã đối chiếu và kết quả xác minh các cảnh báo nếu có.':'Nêu rõ lý do và căn cứ từ chối hồ sơ.'}"></textarea><label class="field-label" for="decision-message">Thông báo gửi khách hàng <span class="muted">(bắt buộc)</span></label><textarea id="decision-message" maxlength="1500" required>${approve?'Hồ sơ của Quý khách đã được duyệt điều kiện và chuyển sang bước xác định số tiền bồi thường.':''}</textarea>${warn?'<label class="confirm-check"><input type="checkbox" id="acknowledge-warnings" required><span>Tôi đã xác minh các cảnh báo trên và ghi căn cứ chấp thuận trong phần phê duyệt.</span></label>':''}<label class="confirm-check"><input type="checkbox" id="confirm-decision" required><span>Tôi đã kiểm tra hồ sơ và xác nhận lưu quyết định này.</span></label><p class="dialog-error" id="decision-error" role="alert"></p></div><div class="dialog-actions"><button type="button" class="btn" id="cancel-decision">Hủy</button><button type="submit" class="btn ${approve?'primary':'danger'}" id="save-decision">${approve?'Xác nhận phê duyệt':'Xác nhận từ chối'}</button></div></form>`;
  dlg.showModal();const close=()=>{if(!posting)dlg.close();};dlg.querySelector('.close').onclick=close;$('#cancel-decision').onclick=close;dlg.oncancel=e=>{if(posting)e.preventDefault();};
  $('#decision-form').onsubmit=async e=>{
   e.preventDefault();if(posting)return;
   const reason=$('#decision-reason').value.trim(),customerMessage=$('#decision-message').value.trim(),acknowledgeWarnings=$('#acknowledge-warnings')?.checked===true;
   if(!reason||!customerMessage||!$('#confirm-decision').checked||warn&&!acknowledgeWarnings){$('#decision-error').textContent='Điền đủ thông tin và xác nhận các mục bắt buộc.';return;}
   posting=true;$('#save-decision').disabled=true;$('#cancel-decision').disabled=true;$('#save-decision').textContent='Đang lưu…';$('#decision-error').textContent='';
   try{await B.decide(id,{action,reason,customerMessage,acknowledgeWarnings,version,evaluationId,rowVersion,requestId});dlg.close();await B.refresh();toast(approve?'Đã duyệt điều kiện và chuyển hồ sơ sang Chờ chi trả.':'Đã lưu quyết định từ chối và thông báo cho khách hàng.');}
   catch(err){$('#decision-error').textContent=err.message;}
   finally{posting=false;if($('#save-decision')){$('#save-decision').disabled=false;$('#cancel-decision').disabled=false;$('#save-decision').textContent=approve?'Xác nhận phê duyệt':'Xác nhận từ chối';}}
  };
 }
 async function loadViewer(){
  const token=++viewerToken,group=selected.portalFiles.filter(f=>f.category===docType),stage=$('#document-stage');revoke();
  $('#file-select').innerHTML=group.length?group.map((f,i)=>`<option value="${i}" ${i===docIndex?'selected':''}>${esc(f.name)}</option>`).join(''):'<option>Chưa có tệp</option>';
  $('#file-select').onchange=e=>{docIndex=Number(e.target.value);zoom=100;rotation=0;loadViewer();if(detailTab==='ocr')renderDetailBody();};
  const meta=group[Math.min(docIndex,group.length-1)];$('#file-size').textContent=meta?(meta.size/1024/1024).toFixed(2)+' MB':'';$('#download-file').disabled=true;
  if(!meta){stage.innerHTML='<div class="empty"><p>Chưa có chứng từ cho loại giấy tờ này.</p></div>';return;}
  stage.innerHTML='<div class="loading">Đang tải chứng từ…</div>';
  try{
   const record=preview?{blob:await(await fetch('/staff/demo/'+meta.name)).blob()}:await B.getFile(meta.id,{preview:true});
   if(token!==viewerToken||screen!=='detail')return;currentBlob={blob:record.blob,meta};
   if(meta.type.includes('xml')){stage.innerHTML='<pre id="document-content"></pre>';const text=await record.blob.text();if(token!==viewerToken)return;$('#document-content').textContent=text;}
   else{const url=URL.createObjectURL(record.blob);urls.push(url);stage.innerHTML=meta.type==='application/pdf'?`<iframe title="${esc(meta.name)}" src="${url}"></iframe>`:`<img id="document-image" src="${url}" alt="${esc(meta.name)}">`;}
   $('#download-file').disabled=false;transformImage();
  }catch(e){if(token===viewerToken)stage.innerHTML=`<div class="empty"><p>${esc(e.message||'Không tải được chứng từ.')}</p><button class="btn" id="retry-file">Thử lại</button></div>`;if($('#retry-file'))$('#retry-file').onclick=loadViewer;}
 }
 function transformImage(){if($('#zoom-label'))$('#zoom-label').textContent=zoom+'%';const img=$('#document-image');if(img){img.style.width=zoom+'%';img.style.transform='rotate('+rotation+'deg)';img.style.transformOrigin=rotation?'center center':'top left';}else if(selected&&$('#zoom-label'))$('#zoom-label').textContent='—';}
 async function downloadCurrent(){if(!currentBlob)return;let blob=currentBlob.blob;if(['image/heic','image/heif'].includes(currentBlob.meta.type)){try{blob=(await B.getFile(currentBlob.meta.id)).blob;}catch(e){toast(e.message);return;}}const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=currentBlob.meta.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 function openSupplement(){
  if(preview){toast('Dữ liệu minh họa không thể gửi thông báo. Hãy chọn hồ sơ thật từ SQL.');return;}
  if(['QUEUED','RUNNING'].includes(detail?.ocrJob?.StatusCode)){toast('OCR đang chạy. Hãy chờ đọc xong chứng từ.');return;}
  const c=selected,dlg=$('#staff-dialog'),requestId=crypto.randomUUID(),version=c.version,id=c.id;
  dlg.innerHTML=`<form id="supplement-form"><div class="dialog-head"><h2 id="dialog-title">Yêu cầu bổ sung chứng từ</h2><button type="button" class="close" aria-label="Đóng">×</button></div><div class="dialog-body"><p>Chọn chứng từ cần cập nhật cho hồ sơ <b>${esc(id)}</b>. Thông báo sẽ được gửi đến cổng khách hàng.</p>${B.requiredDocs(c.portalForm.treatment).map(t=>`<div class="supp-item"><input type="checkbox" id="need-${t}" name="category" value="${t}"><label for="need-${t}">${types[t]}</label><select data-reason="${t}" aria-label="Lý do yêu cầu ${types[t]}"><option value="BLURRY">Ảnh mờ, khó đọc</option><option value="CROPPED">Thiếu góc / trang</option><option value="MISSING">Thiếu chứng từ</option><option value="OTHER">Cần làm rõ</option></select></div>`).join('')}<label class="field-label" for="supplement-note">Hướng dẫn gửi khách hàng <span class="muted">(bắt buộc)</span></label><textarea id="supplement-note" maxlength="900" placeholder="Ví dụ: Vui lòng chụp lại hóa đơn đủ 4 góc, rõ số hóa đơn và tổng tiền." required></textarea><label class="confirm-check"><input type="checkbox" id="confirm-supplement" required><span>Tôi đã xem chứng từ gốc và xác nhận yêu cầu bổ sung này cần được gửi tới khách hàng.</span></label><p class="dialog-error" id="supplement-error" role="alert"></p></div><div class="dialog-actions"><button type="button" class="btn" id="cancel-supplement">Hủy</button><button type="submit" class="btn primary" id="send-supplement">Gửi yêu cầu bổ sung</button></div></form>`;
  dlg.showModal();const close=()=>{if(!posting)dlg.close();};dlg.querySelector('.close').onclick=close;$('#cancel-supplement').onclick=close;
  dlg.oncancel=e=>{if(posting)e.preventDefault();};
  $('#supplement-form').onsubmit=async e=>{
   e.preventDefault();if(posting)return;const items=$$('input[name="category"]:checked').map(x=>({category:x.value,issue:dlg.querySelector('[data-reason="'+x.value+'"]').value})),note=$('#supplement-note').value.trim();
   if(!items.length||!note){$('#supplement-error').textContent='Chọn ít nhất một chứng từ và nhập hướng dẫn cụ thể.';return;}
   posting=true;$('#send-supplement').disabled=true;$('#cancel-supplement').disabled=true;$('#send-supplement').textContent='Đang gửi…';$('#supplement-error').textContent='';
   try{await B.requestSupplement(id,{items,note,version,requestId});dlg.close();await B.refresh();toast('Đã gửi yêu cầu bổ sung đến cổng khách hàng.');}
   catch(err){$('#supplement-error').textContent=err.message;}
   finally{posting=false;if($('#send-supplement')){$('#send-supplement').disabled=false;$('#cancel-supplement').disabled=false;$('#send-supplement').textContent='Gửi yêu cầu bổ sung';}}
  };
 }
 function renderGuide(){
  screen='guide';selected=null;revoke();$('#main').innerHTML=heading('Hướng dẫn nghiệp vụ','Theo dõi hồ sơ từ tiếp nhận đến hoàn tất chi trả.','QUY TRÌNH XỬ LÝ')+'<div class="guide-grid">'+tabs.map((t,i)=>`<section class="panel guide-card"><span class="pill ${t.color}">TAB ${i+1} · ${t.label}</span><h2>${['Kiểm tra trước khi từ chối','Gửi đúng yêu cầu bổ sung','Thẩm định điều kiện bảo hiểm','Xác định tiền và chi trả','Tra cứu hồ sơ đã chi trả'][i]}</h2><p>${t.desc}</p><ul>${[
 ['Xem mã lỗi, bằng chứng và quy tắc liên quan.','Khách hàng chỉ nhận từ chối chính thức sau quyết định của nhân viên.','Ca đặc biệt cần chuyển thẩm định ngoại lệ.'],
 ['Xem tệp gốc và chọn đúng loại giấy tờ cần bổ sung.','Ghi rõ yêu cầu chụp lại hoặc thông tin còn thiếu.','Khách hàng gửi bổ sung trên cùng mã hồ sơ; lưu phiên bản mới.'],
 ['Đối chiếu lời khai, OCR và dữ liệu hợp đồng.','Hồ sơ mới chờ OCR chưa được xem là đủ điều kiện.','Chỉ duyệt điều kiện tại tab này; không nhập số tiền.'],
 ['Chỉ tiếp nhận hồ sơ đã được duyệt điều kiện.','Đối chiếu bảng kê, phân loại và xác nhận từng dòng chi phí.','Đối soát thông tin thụ hưởng trước thanh toán mô phỏng.'],
 ['Xem hồ sơ có trạng thái Đã chi trả.','Tra cứu chứng từ, kết quả xử lý và lịch sử chi trả.','Hồ sơ mới trả một phần vẫn ở luồng xử lý cho đến khi hoàn tất.']
 ][i].map(s=>'<li>'+s+'</li>').join('')}</ul></section>`).join('')+'</div>'+`<div class="notice">${icon('info')}<span><b>Ưu tiên khi có nhiều lỗi:</b> thiếu/lỗi chứng từ → Tab 2; vi phạm điều kiện hoặc trùng hóa đơn → Tab 1; cảnh báo cần thẩm định → Tab 3. Tab 4 chỉ dành cho hồ sơ đã duyệt điều kiện. Thứ tự này được áp dụng khi có kết quả quy tắc, không suy đoán từ lời khai.</span></div>`;syncHeader();
 }

 const statusNames={SUBMITTED:'Mới gửi',PROCESSING:'Đang đọc OCR',AUTO_REJECTED:'Từ chối tự động',PENDING_INFO:'Cần bổ sung',MANUAL_REVIEW:'Chờ thẩm định',PAYMENT_SETTLEMENT:'Chờ chi trả',REJECTED:'Đã từ chối',PAID:'Đã chi trả'};
 function bars(rows,label,value,fmt=v=>v){
  const max=Math.max(1,...rows.map(value));
  return '<div class="hbars">'+rows.map(r=>`<div class="hbar" title="${esc(label(r))}: ${esc(fmt(value(r)))}"><span class="hbar-label">${esc(label(r))}</span><span class="hbar-track"><span class="hbar-fill" style="width:${Math.max(2,value(r)/max*100)}%"></span></span><b>${esc(fmt(value(r)))}</b></div>`).join('')+'</div>';
 }
 async function renderDashboard(){
  screen='dashboard';selected=null;revoke();const token=++loadToken;
  $('#main').innerHTML=heading('Bảng điều hành','Hiệu quả tự động hóa, chất lượng OCR và danh sách hồ sơ cần chú ý trục lợi.','QUẢN LÝ VẬN HÀNH',`<button class="btn" id="dash-refresh">${icon('refresh')}Làm mới</button>`)+'<div class="loading" role="status">Đang tổng hợp số liệu từ SQL Server…</div>';syncHeader();
  $('#dash-refresh').onclick=renderDashboard;
  if(preview){$('#main .loading').textContent='Bảng điều hành chỉ dùng dữ liệu SQL thật.';return;}
  let d;try{d=await B.dashboard();}catch(e){if(token===loadToken)$('#main .loading').textContent=e.message;return;}
  if(token!==loadToken||screen!=='dashboard')return;
  const t=d.totals,auto=d.autoRoutes.reduce((s,r)=>s+r.claims,0),f=d.fraud;
  const tile=(label,value,note,color='')=>`<div class="stat ${color}"><div class="stat-head"><span>${label}</span></div><strong>${value}</strong><small>${note}</small></div>`;
  const html=heading('Bảng điều hành','Hiệu quả tự động hóa, chất lượng OCR và danh sách hồ sơ cần chú ý trục lợi.','QUẢN LÝ VẬN HÀNH',`<button class="btn" id="dash-refresh">${icon('refresh')}Làm mới</button>`)+
   '<section class="stats" aria-label="Chỉ số chính">'+
   tile('Hồ sơ đã nhận',t.claims,'Tổng yêu cầu '+amount(t.claimedAmount),'green')+
   tile('Tự động phân luồng',auto,(t.claims?Math.round(auto/t.claims*100):0)+'% hồ sơ có kết quả rule engine','blue')+
   tile('Tỷ lệ phải bổ sung',d.supplementRate+'%','Hồ sơ từng nhận yêu cầu bổ sung','amber')+
   tile('Đã chi trả',t.paidClaims,amount(t.paidAmount)+' (mô phỏng)','')+
   '</section><div class="dash-grid">'+
   `<section class="panel"><div class="panel-head"><div><h2>Hồ sơ theo trạng thái</h2><p>Trạng thái hiện tại của mọi hồ sơ đã gửi.</p></div></div>${d.byStatus.length?bars(d.byStatus,r=>statusNames[r.status]||r.status,r=>r.claims):'<p class="muted">Chưa có hồ sơ.</p>'}</section>`+
   `<section class="panel"><div class="panel-head"><div><h2>Phân luồng tự động</h2><p>Kết quả rule engine lần chạy gần nhất của mỗi hồ sơ.</p></div></div>${d.autoRoutes.length?bars(d.autoRoutes,r=>statusNames[r.route]||r.route,r=>r.claims):'<p class="muted">Chưa chạy đối chiếu quy tắc.</p>'}</section>`+
   `<section class="panel"><div class="panel-head"><div><h2>OCR + AI cục bộ</h2><p>Tesseract đọc chứng từ, VietOCR khôi phục dấu tiếng Việt.</p></div></div>${info([['Lượt đọc thành công',String(d.ocr.runs)],['Thời gian trung bình / tệp',d.ocr.avgSeconds==null?'—':d.ocr.avgSeconds+' giây'],['Điểm engine trung bình',d.ocr.avgConfidence==null?'—':d.ocr.avgConfidence+'/100'],['Tệp được AI sửa dấu',d.ocr.aiDocs+' tệp · '+d.ocr.aiWords+' từ']])}</section>`+
   `<section class="panel"><div class="panel-head"><div><h2>Hồ sơ nhận 30 ngày gần nhất</h2><p>Theo ngày gửi (giờ Việt Nam).</p></div></div>${d.daily.length?bars(d.daily,r=>date(r.day),r=>r.claims):'<p class="muted">Chưa có hồ sơ trong 30 ngày.</p>'}</section>`+
   '</div>'+
   `<section class="panel"><div class="panel-head"><div><h2>Hồ sơ cần chú ý trục lợi</h2><p>Luật F1–F5 bắt ${f.rulesCount} hồ sơ · Học máy Isolation Forest bắt ${f.mlCount} hồ sơ ${f.mlReady?'':'(cần ≥ 30 hồ sơ để huấn luyện)'} · trên ${f.portfolioSize} hồ sơ.</p></div><span class="pill ${f.flagged.length?'amber':'gray'}">${f.flagged.length} hồ sơ</span></div>`+
   (f.flagged.length?'<div class="table-scroll"><table><thead><tr><th>HỒ SƠ</th><th>NGƯỜI ĐƯỢC BẢO HIỂM</th><th>DẤU HIỆU</th><th>ĐIỂM HỌC MÁY</th><th></th></tr></thead><tbody>'+f.flagged.map(r=>`<tr><td><strong>${esc(r.claimNumber)}</strong><small>${esc(statusNames[r.status]||r.status)} · ${date(r.visitDate)}</small></td><td>${esc(r.name)}<small>${esc(r.hospital)} · ${amount(r.amount)}</small></td><td>${r.codes.map(c=>'<span class="pill amber" title="'+esc(fraudNames[c]||c)+'">'+esc(c.slice(0,2))+'</span>').join(' ')}${r.anomalous?' <span class="pill red">ML</span>':''}<small>${esc(r.reasons[0]||(r.topFactors[0]?r.topFactors[0].text||r.topFactors[0].label:''))}</small></td><td>${scoreMeter(r.score)}</td><td>${records().some(c=>c.id===r.claimNumber)?`<a class="row-action" href="#claim/${encodeURIComponent(r.claimNumber)}">Mở${icon('arrow')}</a>`:''}</td></tr>`).join('')+'</tbody></table></div>':'<div class="empty"><h3>Chưa có hồ sơ bất thường</h3><p>Các cảnh báo xuất hiện khi danh mục có dấu hiệu trùng tài khoản, tăng đột biến, điều trị ngay sau thời gian chờ, nộp dày đặc hoặc bị mô hình đánh giá bất thường.</p></div>')+'</section>'+
   `<p class="muted dash-foot">Cập nhật ${time(d.generatedAt)} · Chỉ đọc dữ liệu, không thay đổi trạng thái hồ sơ.</p>`;
  $('#main').innerHTML=html;$('#dash-refresh').onclick=renderDashboard;syncHeader();
 }
 function navigate(){
  if(posting)return;window.scrollTo(0,0);const hash=location.hash||'#queue';
  const match=/^#claim\/(.+)$/.exec(hash);
  if(match){openDetail(decodeURIComponent(match[1]));return;}loadToken++;viewerToken++;
  if(hash==='#history')renderHistory();else if(hash==='#guide')renderGuide();else if(hash==='#dashboard')renderDashboard();else renderQueue();
  enterView();
 }
 window.addEventListener('hashchange',navigate);
 window.addEventListener('claimdesk-changed',()=>{
  lastSync=new Date();if(preview)return;
  if(screen==='detail'&&selected){
   const next=B.read().find(c=>c.id===selected.id);
   if(!next)return navigate();
   if(next.version!==selected.version||next.workflowStatus!==selected.workflowStatus||next.updatedAt!==selected.updatedAt){
    if($('#staff-dialog').open&&!posting){$('#staff-dialog').close();toast('Hồ sơ vừa có cập nhật. Hãy kiểm tra lại phiên bản mới.');}
    selected=next;openDetail(next.id,true);
   }return;
  }
  const focus=document.activeElement?.id,start=document.activeElement?.selectionStart;
  if(screen==='queue')renderQueue();else if(screen==='history')renderHistory();
  if(focus&&$('#'+focus)){const el=$('#'+focus);el.focus();if(typeof start==='number'&&el.type==='text')el.setSelectionRange(start,start);}
 });
 window.addEventListener('beforeunload',revoke);
 window.StaffPortal={get preview(){return preview;},queueIndex};
 navigate();
})();
