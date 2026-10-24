(function(){
 const form=document.querySelector('#login-form'),error=document.querySelector('#login-error'),button=document.querySelector('#login-button'),password=document.querySelector('#password'),toggle=document.querySelector('#toggle-password');
 const target=user=>{const next=new URLSearchParams(location.search).get('next')||'';const customer=user.role==='CUSTOMER';return customer?(next.startsWith('/customer/')?next:'/customer/'):(next==='/'||next.startsWith('/staff')?next:'/');};
 toggle.onclick=()=>{const visible=password.type==='password';password.type=visible?'text':'password';toggle.textContent=visible?'Ẩn':'Hiện';toggle.setAttribute('aria-pressed',String(visible));toggle.setAttribute('aria-label',visible?'Ẩn mật khẩu':'Hiện mật khẩu');};
 form.onsubmit=async e=>{
  e.preventDefault();if(button.disabled)return;button.disabled=true;button.querySelector('span').textContent='Đang đăng nhập…';error.hidden=true;
  try{
   const response=await fetch('/api/login',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:form.username.value.trim(),password:password.value})});
   const data=await response.json();if(!response.ok)throw Error(data.error||'Không đăng nhập được.');password.value='';location.replace(target(data.user));
  }catch(e){error.textContent=e.message||'Không kết nối được máy chủ. Vui lòng thử lại.';error.hidden=false;password.focus();}
  finally{button.disabled=false;button.querySelector('span').textContent='Đăng nhập';}
 };
})();
