'use strict';
const fs=require('node:fs/promises'),assert=require('node:assert/strict');
const base='http://127.0.0.1:'+(process.env.PORT||4173),cookies=[];let count=0;
const check=(v,label)=>{assert.ok(v,label);count++;};
async function post(url,data,cookie,origin=base){const r=await fetch(base+url,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie||''},body:JSON.stringify(data)});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
async function run(){
 const lines=(await fs.readFile('.local-accounts.txt','utf8')).split(/\r?\n/);
 async function login(username){const password=lines.find(l=>l.startsWith(username+' : ')).split(' : ')[1];const r=await post('/api/login',{username,password});check(r.status===200,'Login '+username);cookies.push(r.cookie);return r.cookie;}
 const staff=await login('demo.staff'),customer=await login('demo.customer.a');
 check((await post('/api/mock-tax/verify',{})).status===401,'Anonymous blocked');
 check((await post('/api/mock-tax/verify',{},customer)).status===403,'Customer blocked');
 check((await post('/api/mock-tax/verify',{},staff,'http://other.invalid')).status===403,'Foreign origin blocked');
 for(const [InvoiceNumber,want] of [['00010001','VALID'],['00010002','CANCELLED'],['00010003','REPLACED'],['00010004','NOT_FOUND'],['00010005','ERROR'],['999999','UNKNOWN']]){
  const r=await post('/api/mock-tax/verify',{SellerTaxCode:'MST-DEMO-001',TemplateNumber:'DEMO-01',Series:'DEMO/26E',InvoiceNumber},staff);
  check(r.status===200&&r.body.source==='MOCK'&&r.body.status===want,'Mock '+want);
 }
 check((await post('/api/mock-tax/verify',{},staff)).body.status==='UNKNOWN','Missing keys unknown');
 check((await post('/api/staff/claims/CLM-NOT-EXIST/evaluate',{},customer)).status===403,'Customer cannot run rules');
 console.log('PASS: '+count+' rules API and authorization checks.');
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{for(const c of cookies)await post('/api/logout',{},c);});
