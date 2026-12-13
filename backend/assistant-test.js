'use strict';
// Kiểm thử trợ lý hồ sơ: độ chính xác phân loại trên câu hỏi chưa từng có trong dữ liệu huấn luyện
// (có dấu và không dấu), và câu trả lời đúng dữ liệu, đúng quyền sở hữu.
const path=require('node:path');
const dbPath=path.join(__dirname,'db.js');
require.cache[dbPath]={id:dbPath,filename:dbPath,loaded:true,exports:{query:async()=>[[]]}};
const {classify,answer,INTENTS,fold}=require('./assistant');
let pass=0,total=0;const check=(ok,name)=>{total++;if(ok)pass++;else console.log('FAIL '+name);};
const heldOut=[
 ['GREETING','chào em'],['GREETING','xin chao ban nhe'],['GREETING','hi'],
 ['THANKS','ok cam on em'],['THANKS','cảm ơn em nhiều'],
 ['STATUS','hồ sơ bồi thường của mình tới đâu rồi'],['STATUS','ho so cua toi duoc duyet chua'],['STATUS','cho tôi xem tình trạng yêu cầu'],['STATUS','bao giờ có kết quả xét duyệt'],['STATUS','hồ sơ CLM-2026-0001 sao rồi'],['STATUS','kiem tra tien do ho so giup toi'],
 ['MISSING_DOCS','mình phải bổ sung giấy tờ nào'],['MISSING_DOCS','thieu chung tu gi vay'],['MISSING_DOCS','sao bắt tôi nộp lại'],['MISSING_DOCS','cần gửi thêm gì nữa không'],['MISSING_DOCS','nhan vien yeu cau bo sung gi vay'],
 ['PAYMENT','khi nào được trả tiền'],['PAYMENT','tien boi thuong da ve chua'],['PAYMENT','tôi được chi trả bao nhiêu'],['PAYMENT','đợt 2 bao giờ chuyển'],['PAYMENT','chuyển tiền vào tài khoản nào vậy'],['PAYMENT','con bao nhieu tien chua nhan'],
 ['REJECT_REASON','vi sao ho so bi tu choi'],['REJECT_REASON','lý do không duyệt hồ sơ là gì'],['REJECT_REASON','bị từ chối bồi thường phải làm sao'],['REJECT_REASON','tại sao không được bồi thường'],
 ['REQUIRED_DOCS','nộp hồ sơ ngoại trú cần giấy gì'],['REQUIRED_DOCS','can nhung chung tu nao de yeu cau boi thuong'],['REQUIRED_DOCS','nằm viện thì chuẩn bị giấy tờ gì'],['REQUIRED_DOCS','có nộp được hóa đơn xml không'],
 ['WAITING_PERIOD','mới tham gia bảo hiểm 10 ngày có được bồi thường không'],['WAITING_PERIOD','thoi gian cho bao lau'],['WAITING_PERIOD','bệnh đặc biệt thì chờ mấy ngày'],
 ['PHOTO_TIPS','ảnh của tôi bị báo mờ'],['PHOTO_TIPS','chup chung tu the nao cho ro'],['PHOTO_TIPS','file pdf được không'],['PHOTO_TIPS','tải ảnh lên bị lỗi quá tối'],
 ['HUMAN','cho tôi gặp nhân viên'],['HUMAN','so tong dai la bao nhieu'],['HUMAN','muốn nói chuyện với người tư vấn'],
];
const train=new Set(Object.values(INTENTS).flat().map(fold));
check(heldOut.every(([,q])=>!train.has(fold(q))),'câu kiểm thử không trùng câu huấn luyện');
let right=0;const wrong=[];
for(const [want,q] of heldOut){const got=classify(q).intent;if(got===want)right++;else wrong.push(`${q} → ${got} (đúng: ${want})`);}
const acc=right/heldOut.length;
console.log(`Độ chính xác phân loại trên ${heldOut.length} câu chưa gặp: ${right}/${heldOut.length} = ${(acc*100).toFixed(1)}%`);
wrong.forEach(w=>console.log('  sai: '+w));
check(acc>=.85,'độ chính xác ≥ 85%');
check(classify('giá vàng hôm nay bao nhiêu').intent==='UNKNOWN'||classify('giá vàng hôm nay bao nhiêu').score<.3,'câu ngoài phạm vi không bị gán bừa');

const regression=[
 ['MISSING_DOCS','chung tu nao dang bi thieu'],
 ['MISSING_DOCS','hồ sơ của mình còn thiếu chứng từ nào'],
 ['PHOTO_TIPS','anh hoa don bi bao mo'],
 ['PHOTO_TIPS','ảnh của em bị báo quá mờ'],
 ['HUMAN','số tổng đài hỗ trợ bao nhiêu'],
 ['HUMAN','so tong dai goi so may'],
];
for(const [intent,text] of regression){
 check(!train.has(fold(text))&&classify(text).intent===intent,'phân loại câu mới: '+text);
}
const ambiguous=answer('hồ sơ bồi thường cần gì',[]);
check(ambiguous.intent==='UNKNOWN'&&ambiguous.suggestions.length>0,'câu mơ hồ được hỏi lại');
const base={portalForm:{visitDate:'2026-10-15',bank:'Vietcombank',bankAccount:'001234567890',treatment:'OUTPATIENT'},name:'Nguyễn Văn An',customerId:'9'};
const claims=[
 {...base,id:'CLM-A',workflowStatus:'PENDING_INFO',updatedAt:'2026-12-10',decision:{type:'supplement',note:'Chụp lại hóa đơn rõ mã số thuế.'}},
 {...base,id:'CLM-B',workflowStatus:'PAID',updatedAt:'2026-11-01',decision:{type:'approve',amount:1800000}},
 {...base,id:'CLM-C',workflowStatus:'PAYMENT_SETTLEMENT',updatedAt:'2026-09-01',partialPayment:{receivedAmount:2000000,pendingAmount:500000,requiredItems:['Đơn thuốc cho dòng Thuốc theo đơn']}},
 {...base,id:'CLM-D',workflowStatus:'AUTO_REJECTED',updatedAt:'2026-08-01'},
];
let r=answer('hồ sơ của tôi đến đâu rồi',claims);
check(r.claimId==='CLM-A'&&/bổ sung/.test(r.reply)&&/mã số thuế/.test(r.reply)&&/3 hồ sơ khác/.test(r.reply),'trạng thái: chọn hồ sơ mới nhất, nêu nội dung bổ sung, nhắc còn hồ sơ khác');
r=answer('CLM-B đã chuyển tiền chưa',claims);
check(r.claimId==='CLM-B'&&/1\.800\.000/.test(r.reply)&&/•••• 7890/.test(r.reply)&&!/001234567890/.test(r.reply),'chi trả: đúng số tiền, che số tài khoản');
r=answer('CLM-C còn bao nhiêu tiền chưa trả',claims);
check(/2\.000\.000/.test(r.reply)&&/500\.000/.test(r.reply)&&/Đơn thuốc/.test(r.reply),'chi trả 2 đợt: đã nhận, còn lại, việc cần bổ sung');
r=answer('CLM-D đến đâu rồi',claims);
check(/thẩm định/.test(r.reply)&&!/từ chối/i.test(r.reply),'kết quả từ chối tự động chưa được nhân viên xác nhận thì không báo cho khách');
r=answer('CLM-D tại sao bị từ chối',claims);
check(/không bị từ chối/.test(r.reply),'chưa có quyết định từ chối thì không nói là bị từ chối');
r=answer('CLM-ZZZ đến đâu rồi',claims);
check(r.claimId===null&&/Không tìm thấy hồ sơ CLM-ZZZ/.test(r.reply),'không lộ hồ sơ ngoài tài khoản');
r=answer('tôi cần bổ sung gì',[]);
check(/chưa có hồ sơ/.test(r.reply),'chưa có hồ sơ thì hướng dẫn nộp mới');
r=answer('nằm viện cần giấy tờ gì',claims);
check(/nội trú/.test(r.reply)&&/giấy ra viện/.test(r.reply),'giấy tờ nội trú gồm giấy ra viện');
console.log(`PASS: ${pass}/${total} kiểm thử trợ lý hồ sơ`);process.exitCode=pass===total?0:1;
