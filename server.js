'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const api=require('./backend/api');
const ocr=require('./backend/ocr');
const files={'/assets/tokens.css':'assets/tokens.css','/assets/logo.svg':'assets/logo.svg','/assets/insurance-logo.png':'assets/insurance-logo.png','/':'index.html','/index.html':'index.html','/staff':'index.html','/style.css':'style.css','/app.js':'app.js','/staff-portal.js':'staff-portal.js',
 '/api-store.js':'api-store.js','/portal-bootstrap.js':'portal-bootstrap.js','/customer/':'customer/index.html','/customer/index.html':'customer/index.html',
 '/customer/customer.css':'customer/customer.css','/customer/customer.js':'customer/customer.js','/customer/assistant.js':'customer/assistant.js','/login':'login/index.html','/login/':'login/index.html',
 '/login/login.css':'login/login.css','/login/login.js':'login/login.js','/staff/':'index.html',
 '/staff/staff.css':'staff/staff.css','/staff/staff.js':'staff/staff.js',
 '/staff/demo/01_hoa-don.png':'test-data/chung-tu-ngoai-tru/01_hoa-don.png',
 '/staff/demo/02_bang-ke.png':'test-data/chung-tu-ngoai-tru/02_bang-ke.png',
 '/staff/demo/03_don-thuoc.png':'test-data/chung-tu-ngoai-tru/03_don-thuoc.png'};
const server=http.createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','same-origin');res.setHeader('X-Frame-Options','SAMEORIGIN');
 let url;try{url=new URL(req.url,'http://localhost');}catch{res.writeHead(400);return res.end();}
 if(url.pathname.startsWith('/api/'))return api.handle(req,res,url);
 if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);return res.end();}
 if(url.pathname==='/customer'){res.writeHead(302,{Location:'/customer/'});return res.end();}
 const file=files[url.pathname];if(!file){res.writeHead(404);return res.end('Not found');}
 res.setHeader('Content-Type',file.endsWith('.png')?'image/png':file.endsWith('.svg')?'image/svg+xml':file.endsWith('.css')?'text/css; charset=utf-8':file.endsWith('.js')?'text/javascript; charset=utf-8':'text/html; charset=utf-8');res.setHeader('Cache-Control','no-store');
 if(req.method==='HEAD')return res.end();
 fs.createReadStream(path.join(__dirname,file)).on('error',()=>{res.statusCode=404;res.end('Not found');}).pipe(res);
});
server.on('error',err=>{console.error(err.code==='EADDRINUSE'?'Port is in use. Stop the previous project server and run again.':err.message);process.exitCode=1;});
const port=Number(process.env.PORT)||4173,host=process.env.HOST||'127.0.0.1';
server.listen(port,host,()=>{console.log('OCR_BaoHiem: http://'+host+':'+port+'/login/ (SQL Server backend)');ocr.start();});
