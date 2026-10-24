'use strict';
const crypto=require('node:crypto');
const {promisify}=require('node:util');
const {query}=require('./db');
const scrypt=promisify(crypto.scrypt);
const digest=v=>crypto.createHash('sha256').update(v).digest('hex');
async function hashPassword(password){
 const salt=crypto.randomBytes(16).toString('hex');
 const key=await scrypt(password,salt,64);
 return 'scrypt$'+salt+'$'+key.toString('hex');
}
async function verifyPassword(password,hash){
 const [scheme,salt,hex]=String(hash||'').split('$');
 const valid=scheme==='scrypt'&&/^[a-f0-9]{32}$/.test(salt||'')&&/^[a-f0-9]{128}$/.test(hex||'');
 const actual=await scrypt(password,valid?salt:'00000000000000000000000000000000',64);
 return valid&&crypto.timingSafeEqual(actual,Buffer.from(hex,'hex'));
}
const publicUser=u=>({id:String(u.UserId),username:u.Username,name:u.FullName,role:u.RoleCode});
async function session(req){
 const token=/(?:^|;\s*)claimdesk_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
 if(!token)return null;
 const [rows]=await query(`SELECT u.UserId,u.Username,u.RoleCode,p.FullName FROM ins.WebSession s
 JOIN ins.AppUser u ON u.UserId=s.UserId JOIN ins.Person p ON p.PersonId=u.PersonId
 WHERE s.TokenHash=@hash AND s.ExpiresAt>SYSUTCDATETIME() AND u.IsEnabled=1`,{hash:digest(token)});
 return rows[0]?publicUser(rows[0]):null;
}
const attempts=new Map();
async function login(req,res,body){
 const username=String(body.username||'').trim(),password=String(body.password||'');
 if(!username||username.length>100||!password||password.length>256)throw Object.assign(Error('Vui lòng nhập tên đăng nhập và mật khẩu hợp lệ.'),{status:400});
 const key=req.socket.remoteAddress+'|'+username.toLowerCase(),now=Date.now();
 for(const [k,v] of attempts)if(v.until<now)attempts.delete(k);
 const rate=attempts.get(key)||{count:0,until:now+15*60*1000};
 if(rate.count>=8)throw Object.assign(Error('Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.'),{status:429});
 rate.count++;attempts.set(key,rate);
 const [rows]=await query(`SELECT u.UserId,u.Username,u.RoleCode,u.PasswordHash,u.IsEnabled,p.FullName
 FROM ins.AppUser u JOIN ins.Person p ON p.PersonId=u.PersonId WHERE u.Username=@username`,{username});
 const u=rows[0],ok=await verifyPassword(password,u?.PasswordHash);
 if(!ok||!u.IsEnabled)throw Object.assign(Error('Tên đăng nhập hoặc mật khẩu không đúng, hoặc tài khoản chưa được kích hoạt.'),{status:401});
 const token=crypto.randomBytes(32).toString('hex');
 await query(`DELETE ins.WebSession WHERE ExpiresAt<SYSUTCDATETIME();
 INSERT ins.WebSession(TokenHash,UserId,ExpiresAt) VALUES(@hash,@uid,DATEADD(hour,8,SYSUTCDATETIME()))`,{hash:digest(token),uid:u.UserId});
 attempts.delete(key);
 res.setHeader('Set-Cookie','claimdesk_session='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800'+(process.env.COOKIE_SECURE==='true'?'; Secure':''));
 return publicUser(u);
}
async function logout(req,res){
 const token=/(?:^|;\s*)claimdesk_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
 if(token)await query('DELETE ins.WebSession WHERE TokenHash=@hash',{hash:digest(token)});
 res.setHeader('Set-Cookie','claimdesk_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0'+(process.env.COOKIE_SECURE==='true'?'; Secure':''));
}
module.exports={hashPassword,verifyPassword,session,login,logout};
