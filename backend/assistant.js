'use strict';
// Trợ lý hồ sơ cho khách hàng: hiểu câu hỏi tiếng Việt (có dấu hoặc không dấu) bằng mô hình
// TF-IDF + độ tương đồng cosine huấn luyện ngay trên máy chủ, không gọi API LLM bên ngoài.
// Câu trả lời chỉ lấy từ dữ liệu hồ sơ của chính khách hàng đang đăng nhập; trợ lý không tự
// kết luận quyền lợi, không đổi trạng thái hồ sơ.
const {list,fail}=require('./claims');

const fold=s=>String(s||'').normalize('NFD').replace(/\p{M}/gu,'').replace(/[đĐ]/g,'d').toLowerCase();
const tokens=s=>fold(s).replace(/clm-[\w-]+/g,' ').match(/[a-z0-9]+/g)||[];
function features(text){
 const t=tokens(text),out=[...t];
 for(let i=0;i+1<t.length;i++)out.push(t[i]+'_'+t[i+1]);
 return out;
}

// Mỗi ý định: câu mẫu để huấn luyện (11 ý định). Câu kiểm thử nằm riêng trong assistant-test.js (không trùng).
const INTENTS={
 GREETING:['xin chào','chào bạn','chào trợ lý','hello','hi bạn','alo có ai không','chào buổi sáng'],
 THANKS:['cảm ơn','cảm ơn bạn nhiều','ok cảm ơn','thanks','cám ơn nhé','được rồi cảm ơn'],
 STATUS:['hồ sơ của tôi đến đâu rồi','tình trạng hồ sơ bồi thường','hồ sơ đã được duyệt chưa','khi nào có kết quả','kiểm tra trạng thái yêu cầu','hồ sơ đang xử lý thế nào','yêu cầu bồi thường của tôi sao rồi','hồ sơ đang ở bước nào','xem tiến độ hồ sơ','đã xét duyệt xong chưa'],
 MISSING_DOCS:['tôi cần bổ sung gì','thiếu giấy tờ gì','thiếu chứng từ nào vậy','hồ sơ thiếu chứng từ nào','vì sao phải nộp lại chứng từ','yêu cầu bổ sung là gì','cần chụp lại chứng từ nào','hồ sơ bị thiếu cái gì','tại sao hồ sơ cần bổ sung','phải gửi thêm giấy tờ gì nữa','bổ sung chứng từ như thế nào'],
 PAYMENT:['bao giờ tôi nhận được tiền','đã chuyển tiền chưa','được bồi thường bao nhiêu tiền','số tiền chi trả là bao nhiêu','tiền về tài khoản nào','khi nào chi trả đợt hai','đã nhận được bao nhiêu tiền','còn bao nhiêu tiền chưa trả','tiền bồi thường bao giờ về'],
 REJECT_REASON:['tại sao hồ sơ bị từ chối','lý do từ chối bồi thường','vì sao tôi không được bồi thường','sao hồ sơ không được duyệt','tôi muốn biết vì sao bị từ chối','không đồng ý với quyết định từ chối','bị từ chối thì làm gì'],
 REQUIRED_DOCS:['cần chuẩn bị giấy tờ gì để nộp hồ sơ','nộp yêu cầu bồi thường cần những gì','khám ngoại trú cần chứng từ gì','nằm viện nội trú cần giấy tờ gì','hóa đơn điện tử file xml có được không','cần những loại chứng từ nào','hồ sơ gồm những gì'],
 WAITING_PERIOD:['thời gian chờ là bao lâu','mới mua bảo hiểm có được bồi thường không','bao lâu sau khi tham gia thì được chi trả','bệnh đặc biệt phải chờ bao lâu','vừa ký hợp đồng đi khám có được trả không','thời gian chờ bệnh thông thường'],
 PHOTO_TIPS:['chụp ảnh thế nào cho rõ','ảnh bị mờ phải làm sao','hệ thống báo ảnh mờ','ảnh của mình bị báo quá mờ','ảnh chứng từ bị báo mờ','chụp hóa đơn như thế nào','gửi file pdf có được không','dung lượng file tối đa bao nhiêu','ảnh tối quá không tải lên được','định dạng ảnh nào được chấp nhận'],
 XML_INVOICE:['file xml hóa đơn tải ở đâu','làm sao lấy file xml hóa đơn điện tử','quét mã qr trên hóa đơn ra trang đăng nhập','hóa đơn điện tử tải về thế nào','mã qr bắt đăng nhập mã hồ sơ','có nên nộp file xml không','tra cứu hóa đơn điện tử của bệnh viện ở đâu'],
 HUMAN:['tôi muốn gặp nhân viên','số điện thoại tổng đài','số tổng đài hỗ trợ là gì','số tổng đài gọi là số mấy','liên hệ với ai','nói chuyện với người thật','gọi cho nhân viên hỗ trợ','cần người tư vấn trực tiếp'],
};

function train(intents){
 const docs=[];for(const [intent,examples] of Object.entries(intents))for(const e of examples)docs.push({intent,f:features(e)});
 const df=new Map();for(const d of docs)for(const t of new Set(d.f))df.set(t,(df.get(t)||0)+1);
 const idf=t=>Math.log((1+docs.length)/(1+(df.get(t)||0)))+1;
 const vec=f=>{const m=new Map();for(const t of f)m.set(t,(m.get(t)||0)+1);let n=0;for(const [t,c] of m){const w=(1+Math.log(c))*idf(t);m.set(t,w);n+=w*w;}n=Math.sqrt(n)||1;for(const [t,w] of m)m.set(t,w/n);return m;};
 return {vec,examples:docs.map(d=>({intent:d.intent,v:vec(d.f)}))};
}
const MODEL=train(INTENTS);
const cosine=(a,b)=>{let s=0;for(const [t,w] of a){const x=b.get(t);if(x)s+=w*x;}return s;};

/** Phân loại ý định: điểm mỗi ý định = trung bình 2 câu mẫu gần nhất (kNN, k=2). */
function classify(text){
 const v=MODEL.vec(features(text)),by={};
 for(const e of MODEL.examples)(by[e.intent]||=[]).push(cosine(v,e.v));
 const ranked=Object.entries(by).map(([intent,s])=>{s.sort((a,b)=>b-a);return {intent,score:(s[0]+(s[1]??s[0]))/2};}).sort((a,b)=>b.score-a.score);
 const top=ranked[0];
 return {intent:top.score>=.2&&top.score-ranked[1].score>=.03?top.intent:'UNKNOWN',score:Math.round(top.score*1000)/1000,ranked:ranked.slice(0,3)};
}

const money=v=>v==null?'chưa xác định':new Intl.NumberFormat('vi-VN').format(Number(v))+' ₫';
const dmy=v=>v?String(v).slice(0,10).split('-').reverse().join('/'):'—';
const mask=v=>v?'•••• '+String(v).slice(-4):'tài khoản đã khai';
const DOC_NAMES={INVOICE:'hóa đơn tài chính (ảnh, PDF hoặc file XML hóa đơn điện tử)',COST_STATEMENT:'bảng kê chi phí',PRESCRIPTION:'đơn thuốc',DISCHARGE_SUMMARY:'giấy ra viện'};
const SUGGEST=['Hồ sơ của tôi đến đâu rồi?','Tôi cần bổ sung gì?','Khi nào tôi nhận được tiền?','Cần chuẩn bị giấy tờ gì?'];

function statusText(c){
 switch(c.workflowStatus){
  case 'SUBMITTED':case 'PROCESSING':return 'đã được tiếp nhận và hệ thống đang đọc chứng từ (OCR).';
  case 'MANUAL_REVIEW':case 'AUTO_REJECTED':return 'đang được nhân viên thẩm định đối chiếu chứng từ với hợp đồng.';
  case 'PENDING_INFO':return 'đang chờ bạn bổ sung chứng từ.';
  case 'PAYMENT_SETTLEMENT':return 'đã được duyệt điều kiện bảo hiểm và đang ở bước xác định số tiền, chi trả.';
  case 'PAID':return 'đã được chi trả.';
  case 'REJECTED':return 'đã có quyết định từ chối.';
  default:return 'đang được xử lý.';
 }
}

function pickClaim(message,claims){
 const m=/CLM-[\w-]+/i.exec(message||'');
 if(m){const c=claims.find(c=>c.id.toUpperCase()===m[0].toUpperCase());if(c)return {claim:c,explicit:true};return {claim:null,notFound:m[0]};}
 const sorted=[...claims].sort((a,b)=>String(b.updatedAt||b.submittedAt).localeCompare(String(a.updatedAt||a.submittedAt)));
 return {claim:sorted[0]||null,others:sorted.slice(1)};
}

/** Trả lời một câu hỏi dựa trên danh sách hồ sơ của chính khách hàng (hàm thuần, kiểm thử được). */
function answer(message,claims){
 const text=String(message||'').slice(0,500);
 const {intent,score,ranked}=classify(text);
 const {claim:c,others=[],notFound}=pickClaim(text,claims);
 const out=(reply,extra={})=>({intent,confidence:score,reply,claimId:c?.id||null,suggestions:extra.suggestions||SUGGEST.filter(s=>classify(s).intent!==intent).slice(0,3),...extra});
 const needClaim=['STATUS','MISSING_DOCS','PAYMENT','REJECT_REASON'].includes(intent);
 if(notFound&&needClaim)return out(`Không tìm thấy hồ sơ ${notFound} trong tài khoản của bạn. Trợ lý chỉ xem được hồ sơ do chính bạn gửi.`);
 if(needClaim&&!c)return out('Bạn chưa có hồ sơ nào. Chọn "Yêu cầu bồi thường" để gửi hồ sơ đầu tiên; mình có thể hướng dẫn giấy tờ cần chuẩn bị.',{suggestions:['Cần chuẩn bị giấy tờ gì?','Chụp ảnh thế nào cho rõ?']});
 const which=c?`Hồ sơ ${c.id} (khám ngày ${dmy(c.portalForm?.visitDate||c.portalForm?.admissionDate)})`:'';
 const more=others.length?` Bạn còn ${others.length} hồ sơ khác; ghi mã hồ sơ (ví dụ ${others[0].id}) để hỏi riêng.`:'';
 switch(intent){
  case 'GREETING':return out(`Chào ${c?.name||'bạn'}! Mình là trợ lý hồ sơ bồi thường. Mình trả lời về tình trạng hồ sơ, chứng từ cần bổ sung, tiền chi trả và cách chụp chứng từ.`);
  case 'THANKS':return out('Rất vui được hỗ trợ bạn. Khi hồ sơ thay đổi, thông báo sẽ hiện ở biểu tượng chuông.');
  case 'STATUS':{
   let r=`${which} ${statusText(c)}`;
   if(c.workflowStatus==='PENDING_INFO'&&c.decision?.note)r+=` Nội dung cần bổ sung: ${c.decision.note}`;
   if(c.workflowStatus==='PAID'&&c.decision?.amount!=null)r+=` Số tiền: ${money(c.decision.amount)}.`;
   if(c.partialPayment)r+=` Đã nhận đợt 1: ${money(c.partialPayment.receivedAmount)}; còn chờ: ${money(c.partialPayment.pendingAmount)}.`;
   return out(r+more);
  }
  case 'MISSING_DOCS':{
   const items=[...(c.workflowStatus==='PENDING_INFO'&&c.decision?.note?[c.decision.note]:[]),...(c.partialPayment?.requiredItems||[])];
   if(!items.length)return out(`${which} hiện không có yêu cầu bổ sung. Hồ sơ ${statusText(c)}`+more);
   return out(`${which} cần bổ sung:\n- ${items.join('\n- ')}\nVào "Hồ sơ của tôi", mở hồ sơ và chọn "Gửi bổ sung"; hồ sơ giữ nguyên mã, không phải nộp lại từ đầu.`+more);
  }
  case 'PAYMENT':{
   const acc=`${c.portalForm?.bank||'ngân hàng đã khai'} ${mask(c.portalForm?.bankAccount)}`;
   if(c.workflowStatus==='PAID')return out(`${which} đã được chi trả ${money(c.decision?.amount)} vào ${acc}.`+more);
   if(c.partialPayment)return out(`${which} đã chi đợt 1: ${money(c.partialPayment.receivedAmount)} vào ${acc}. Phần còn lại (đợt 2): ${money(c.partialPayment.pendingAmount)} sẽ chi sau khi bạn bổ sung: ${(c.partialPayment.requiredItems||[]).join('; ')||'theo yêu cầu của nhân viên'}.`+more);
   if(c.workflowStatus==='PAYMENT_SETTLEMENT')return out(`${which} đã được duyệt điều kiện; nhân viên đang xác định số tiền theo từng dòng chi phí rồi chi trả vào ${acc}.`+more);
   if(c.workflowStatus==='REJECTED')return out(`${which} đã có quyết định từ chối nên không có khoản chi trả. Hỏi "vì sao bị từ chối" để xem lý do.`+more);
   return out(`${which} chưa đến bước chi trả: hồ sơ ${statusText(c)} Số tiền chỉ được xác định sau khi duyệt điều kiện.`+more);
  }
  case 'REJECT_REASON':
   if(c.workflowStatus!=='REJECTED')return out(`${which} không bị từ chối: hồ sơ ${statusText(c)}`+more);
   return out(`${which} bị từ chối với lý do: ${c.decision?.note||'nhân viên chưa ghi lý do chi tiết'}. Nếu không đồng ý, bạn liên hệ công ty bảo hiểm theo kênh ghi trên hợp đồng để được xem xét lại.`+more);
  case 'REQUIRED_DOCS':{
   const kind=/noi tru|nam vien|xuat vien/.test(fold(text))?'INPATIENT':/ngoai tru|kham/.test(fold(text))?'OUTPATIENT':null;
   const list=t=>['INVOICE','COST_STATEMENT',t==='INPATIENT'?'DISCHARGE_SUMMARY':'PRESCRIPTION'].map(k=>DOC_NAMES[k]).join(', ');
   const r=kind?`Điều trị ${kind==='INPATIENT'?'nội trú':'ngoại trú'} cần: ${list(kind)}.`:`Ngoại trú cần: ${list('OUTPATIENT')}. Nội trú cần: ${list('INPATIENT')}.`;
   return out(r+' Mỗi loại tối đa 5 tệp, JPG/PNG/HEIC/PDF, mỗi tệp không quá 20 MB. Hóa đơn điện tử có mã QR sẽ được hệ thống đọc mã để đối chiếu tự động.');
  }
  case 'WAITING_PERIOD':return out('Theo quy tắc của hợp đồng mẫu: bệnh thông thường chờ 30 ngày, bệnh đặc biệt chờ 365 ngày, tính từ ngày bắt đầu bảo hiểm. Hệ thống tự kiểm tra theo mã bệnh ICD-10 trên chứng từ; hợp đồng thật có thể quy định khác.');
  case 'PHOTO_TIPS':return out('Đặt chứng từ trên nền tối, đủ sáng, chụp thẳng và lấy trọn 4 góc; giữ máy cố định, chạm vào màn hình để lấy nét. Hệ thống kiểm tra độ nét ngay khi chọn ảnh: ảnh quá mờ sẽ bị chặn để bạn chụp lại. Nhận JPG, PNG, HEIC, PDF (tối đa 10 trang), tối đa 20 MB mỗi tệp; hóa đơn điện tử có thể gửi file XML.');
  case 'XML_INVOICE':return out('Nhiều bệnh viện in mã QR dẫn tới trang tra cứu hóa đơn điện tử (ví dụ trang yêu cầu nhập mã hồ sơ hoặc số điện thoại in trên phiếu). Bạn đăng nhập trang đó, tải file XML của hóa đơn rồi nộp vào mục "Hóa đơn tài chính" (có thể nộp kèm ảnh chụp). File XML được hệ thống đọc chính xác từng chữ số, nên hồ sơ ít bị yêu cầu bổ sung hơn ảnh chụp.');
  case 'HUMAN':return out('Mình là trợ lý tự động và chỉ đọc được hồ sơ của bạn. Để trao đổi với nhân viên, bạn liên hệ công ty bảo hiểm theo số tổng đài ghi trên hợp đồng; khi gửi bổ sung, bạn có thể ghi chú để nhân viên thẩm định đọc.');
  default:{
   const guess=ranked[0];
   return out('Mình chưa chắc hiểu câu hỏi. Bạn thử hỏi theo các gợi ý bên dưới, hoặc ghi rõ hơn (ví dụ: "hồ sơ CLM-... đến đâu rồi").',{suggestions:SUGGEST,closest:guess?.intent});
  }
 }
}

async function reply(user,body){
 if(!user||user.role!=='CUSTOMER')fail('Trợ lý hồ sơ dành cho tài khoản khách hàng.',403);
 const message=String(body?.message||'').trim();
 if(!message)fail('Vui lòng nhập câu hỏi.',400);
 if(message.length>500)fail('Câu hỏi tối đa 500 ký tự.',400);
 const claims=(await list(user)).filter(c=>String(c.customerId)===String(user.id));
 return answer(message,claims);
}

module.exports={classify,answer,reply,INTENTS,fold};
