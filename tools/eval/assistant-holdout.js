'use strict';
// Bộ câu hỏi GIỮ LẠI để đo trợ lý hồ sơ một cách trung thực.
// Viết ngày 13/12/2026 SAU khi chốt mô hình; KHÔNG dùng để chỉnh câu mẫu hay ngưỡng.
// Nếu sau này chỉnh mô hình dựa trên lỗi ở bộ này, phải viết bộ mới và ghi rõ trong báo cáo.
// Chạy: node tools/eval/assistant-holdout.js
const path=require('node:path');
const dbPath=path.join(__dirname,'../../backend/db.js');
require.cache[dbPath]={id:dbPath,filename:dbPath,loaded:true,exports:{query:async()=>[[]]}};
const {classify,INTENTS,fold}=require('../../backend/assistant');
const HOLDOUT=[
 ['GREETING','chào shop'],['GREETING','em ơi cho hỏi chút'],['GREETING','good morning'],['GREETING','xin chào trợ lý bảo hiểm'],
 ['THANKS','ok em cảm ơn nha'],['THANKS','tks bạn'],['THANKS','cam on nhieu nhe'],['THANKS','vâng cảm ơn ạ'],
 ['STATUS','yêu cầu của tôi xử lý xong chưa'],['STATUS','tinh trang yeu cau boi thuong cua minh'],['STATUS','hồ sơ nộp hôm trước giờ thế nào rồi'],['STATUS','bên mình duyệt hồ sơ của tôi chưa vậy'],['STATUS','ho so dang o buoc nao vay'],
 ['MISSING_DOCS','mình phải nộp thêm cái gì'],['MISSING_DOCS','sao hồ sơ báo cần bổ sung'],['MISSING_DOCS','con thieu giay to nao khong'],['MISSING_DOCS','nhân viên yêu cầu gửi lại giấy gì'],
 ['PAYMENT','bao lâu thì tiền về'],['PAYMENT','tôi nhận được bao nhiêu tiền bồi thường'],['PAYMENT','đã thanh toán cho tôi chưa'],['PAYMENT','tien chuyen vao ngan hang nao'],['PAYMENT','khoản còn lại khi nào trả'],
 ['REJECT_REASON','sao lại từ chối hồ sơ của tôi'],['REJECT_REASON','ly do ho so bi tu choi la gi'],['REJECT_REASON','không được bồi thường vì sao vậy'],['REJECT_REASON','tôi muốn khiếu nại quyết định từ chối'],
 ['REQUIRED_DOCS','đi khám bệnh cần nộp những giấy gì'],['REQUIRED_DOCS','hồ sơ nội trú gồm những chứng từ nào'],['REQUIRED_DOCS','can chuan bi gi truoc khi nop'],['REQUIRED_DOCS','bảng kê chi phí có bắt buộc không'],
 ['WAITING_PERIOD','mua bảo hiểm được bao lâu thì claim được'],['WAITING_PERIOD','thoi gian cho benh dac biet'],['WAITING_PERIOD','vừa tham gia tuần trước đi khám có được trả không'],['WAITING_PERIOD','bệnh thường phải đợi bao nhiêu ngày'],
 ['PHOTO_TIPS','chụp sao cho hệ thống đọc được'],['PHOTO_TIPS','anh bi mo khong tai len duoc'],['PHOTO_TIPS','up file heic được không'],['PHOTO_TIPS','ảnh tối thì có sao không'],
 ['XML_INVOICE','lấy file xml hóa đơn ở trang nào'],['XML_INVOICE','quet qr hoa don no doi dang nhap'],['XML_INVOICE','hóa đơn điện tử của bệnh viện tải ở đâu'],['XML_INVOICE','tôi có file xml hóa đơn thì nộp thế nào'],
 ['HUMAN','cho xin số hotline'],['HUMAN','muốn gọi điện cho nhân viên'],['HUMAN','có ai hỗ trợ trực tiếp không'],['HUMAN','gap tu van vien'],
];
const train=new Set(Object.values(INTENTS).flat().map(fold));
const overlap=HOLDOUT.filter(([,q])=>train.has(fold(q)));
let right=0,unknown=0;const conf={};const wrong=[];
for(const [want,q] of HOLDOUT){const got=classify(q).intent;(conf[want]||={ok:0,n:0}).n++;if(got===want){right++;conf[want].ok++;}else{if(got==='UNKNOWN')unknown++;wrong.push(`${q}  →  ${got}  (đúng: ${want})`);}}
console.log(`Bộ giữ lại: ${HOLDOUT.length} câu, ${Object.keys(conf).length} ý định, trùng câu mẫu: ${overlap.length}`);
console.log(`Đúng: ${right}/${HOLDOUT.length} = ${(right/HOLDOUT.length*100).toFixed(1)}%  ·  hỏi lại (UNKNOWN): ${unknown}  ·  hiểu sai sang ý khác: ${HOLDOUT.length-right-unknown}`);
for(const [k,v] of Object.entries(conf))console.log(`  ${k.padEnd(15)} ${v.ok}/${v.n}`);
const top1=HOLDOUT.filter(([want,q])=>classify(q).ranked[0].intent===want).length;
console.log(`Tham khảo: nếu luôn chọn ý định điểm cao nhất (bỏ ngưỡng hỏi lại): ${top1}/${HOLDOUT.length} = ${(top1/HOLDOUT.length*100).toFixed(1)}%, nhưng khi sai sẽ trả lời sai ý thay vì hỏi lại.`);
wrong.forEach(w=>console.log('  sai: '+w));
