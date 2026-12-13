'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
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
 res.setHeader('Content-Type',file.endsWith('.png')?'image/png':file.endsWith('.svg')?'image/svg+xml':file.endsWith('.css')?'text/css; charset=utf-8':file.endsWith('.js')?'text/javascript; charset=utf-8':'text/html; charset=utf-8');
 let asset;try{asset=loadAsset(file);}catch{res.writeHead(404);return res.end('Not found');}
 // Trình duyệt giữ bản đã tải và chỉ hỏi lại máy chủ xem tệp có đổi không (304), thay vì tải lại toàn bộ mỗi lần mở trang.
 res.setHeader('Cache-Control','no-cache');res.setHeader('ETag',asset.etag);res.setHeader('Vary','Accept-Encoding');
 if(req.headers['if-none-match']===asset.etag){res.writeHead(304);return res.end();}
 const gzip=asset.gzip&&/\bgzip\b/.test(req.headers['accept-encoding']||'');
 if(gzip)res.setHeader('Content-Encoding','gzip');
 const body=gzip?asset.gzip:asset.body;res.setHeader('Content-Length',body.length);
 if(req.method==='HEAD')return res.end();
 res.end(body);
});
// Tệp tĩnh được đọc một lần và nén sẵn; nếu tệp trên đĩa thay đổi (đang sửa code) thì đọc lại.
const assets=new Map();
function loadAsset(file){
 const full=path.join(__dirname,file),st=fs.statSync(full),key=st.size+'-'+st.mtimeMs;
 const cached=assets.get(file);if(cached&&cached.key===key)return cached;
 const body=fs.readFileSync(full),compressible=!file.endsWith('.png');
 const asset={key,body,etag:'"'+st.size.toString(36)+'-'+Math.floor(st.mtimeMs).toString(36)+'"',gzip:compressible&&body.length>1024?zlib.gzipSync(body,{level:6}):null};
 assets.set(file,asset);return asset;
}
server.on('error',err=>{console.error(err.code==='EADDRINUSE'?'Port is in use. Stop the previous project server and run again.':err.message);process.exitCode=1;});
const port=Number(process.env.PORT)||4173,host=process.env.HOST||'127.0.0.1';
server.listen(port,host,()=>{console.log('OCR_BaoHiem: http://'+host+':'+port+'/login/ (SQL Server backend)');require('./backend/db').warm();ocr.start();});
