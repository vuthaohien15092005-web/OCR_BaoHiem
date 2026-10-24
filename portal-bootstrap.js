(async function(){
 'use strict';
 const customer=location.pathname.startsWith('/customer'),root=document.querySelector(customer?'#app':'#main');
 root.innerHTML='<div style="padding:64px;text-align:center">Đang kết nối dữ liệu tài khoản…</div>';
 try{
  const B=await window.ClaimBridge.ready;
  if(customer?B.user.role!=='CUSTOMER':!['STAFF','ASSESSOR','FINANCE','ADMIN'].includes(B.user.role)){
   root.innerHTML='<div style="padding:64px;text-align:center"><h2>Tài khoản không có quyền truy cập màn hình này</h2><a href="'+(customer?'/':'/customer/')+'">Về màn hình của bạn</a></div>';return;
  }
  const name=document.querySelector(customer?'.account-name':'.profile strong');
  if(name){name.textContent=B.user.name;const label=document.createElement('small');label.textContent=customer?'Tài khoản khách hàng':'Tài khoản nhân viên';name.append(label);}
  const avatar=document.querySelector(customer?'.account .avatar':'.profile .avatar');if(avatar)avatar.textContent=B.user.name.split(' ').slice(-2).map(v=>v[0]).join('');
  const container=document.querySelector(customer?'.account':'.header-right'),logout=document.createElement('button');
  logout.type='button';logout.className=customer?'text-link':'btn';logout.textContent='Đăng xuất';
  logout.onclick=async()=>{logout.disabled=true;try{await B.logout();}catch(e){logout.disabled=false;alert(e.message);}};container.append(logout);
  const load=src=>new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=src;script.onload=resolve;script.onerror=reject;document.body.append(script);});
  await load(customer?'/customer/customer.js':'/staff/staff.js');
  const refresh=()=>{if(!document.hidden)B.refresh().catch(e=>{const toast=document.querySelector('#toast');if(toast){toast.textContent=e.message;toast.classList.add('show');setTimeout(()=>toast.classList.remove('show'),5000);}});};
  document.addEventListener('visibilitychange',refresh);setInterval(refresh,30000);
 }catch(e){root.textContent='Không tải được dữ liệu: '+e.message+' Hãy tải lại trang để thử lại.';}
})();
