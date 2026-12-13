'use strict';
// Tạo danh mục hồ sơ LỊCH SỬ mô phỏng (49 hồ sơ) để bảng điều hành và cảnh báo trục lợi có số liệu khi demo.
//   node demo-files/seed-history.js           tạo (chạy lại không nhân đôi)
//   node demo-files/seed-history.js --reset   xóa đúng các hồ sơ CLM-SEED-* do script này tạo
//   node demo-files/seed-history.js --plan    chỉ in kế hoạch + cảnh báo dự kiến, không cần CSDL
// Hồ sơ thuộc tài khoản 'seed.portfolio' bị khóa (không đăng nhập được) nên không lẫn vào tài khoản demo.customer.*.
// Không có chứng từ/OCR: chỉ dùng để mô hình học "hồ sơ bình thường" và để demo danh sách cần chú ý.

function rng(seed){return()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const iso=d=>d.toISOString().slice(0,10);
const add=(s,n)=>iso(new Date(Date.parse(s+'T00:00:00Z')+n*86400000));

function buildPortfolio(){
 const R=rng(20261213),gauss=()=>Math.sqrt(-2*Math.log(R()||1e-9))*Math.cos(2*Math.PI*R());
 const amount=()=>Math.round(950000*Math.exp(.45*gauss())/1000)*1000;
 const hospitals=['BỆNH VIỆN ĐA KHOA HÀ ĐÔNG','PHÒNG KHÁM ĐA KHOA AN PHÚC','BỆNH VIỆN BẠCH MAI','PHÒNG KHÁM ĐA KHOA MINH ĐỨC','BỆNH VIỆN THANH NHÀN','CƠ SỞ Y TẾ MÔ PHỎNG OCR DEMO'];
 const people=['Trần Minh Tuấn','Đỗ Ngọc Hạnh','Lê Hoàng Phúc','Phạm Thùy Linh','Võ Khánh An','Bùi Đức Thắng','Đặng Hải Yến','Hoàng Nhật Vy','Vũ Thanh Tùng','Hồ Bảo Ngân','Lý Quốc Đạt','Ngô Gia Huy','Trịnh Mai Phương','Phan Đức Long','Đinh Thu Trang','Tạ Quang Minh','Lưu Thị Mai','Cao Văn Hùng','Mai Anh Thư','Kiều Văn Nam','Dương Thị Lan','Hà Minh Khôi','Chu Thanh Hằng','Quách Gia Bảo','Lâm Thị Thu'];
 const diagnoses=['Viêm họng cấp','Viêm phế quản cấp','Viêm dạ dày','Cảm cúm','Viêm xoang cấp','Viêm kết mạc','Rối loạn tiêu hóa'];
 const claims=[];let n=0;
 const push=(c)=>claims.push({number:'CLM-SEED-'+String(++n).padStart(4,'0'),status:c.status||(R()<.85?'PAID':'REJECTED'),diagnosis:diagnoses[Math.floor(R()*diagnoses.length)],...c});
 // 36 hồ sơ bình thường rải đều 01/2026 – 11/2026, mỗi người tài khoản riêng
 for(let i=0;i<36;i++){const p=i%people.length;push({person:people[p],member:'MB-SEED-'+String(p+1).padStart(2,'0'),account:'97'+String(1000000+p*7919).slice(-8),hospital:hospitals[Math.floor(R()*5)],visit:add('2026-01-05',Math.floor(i*9.1+R()*5)),amount:amount()});}
 // F1: một tài khoản nhận tiền cho 3 người khác nhau trong 2 tháng
 ['Nguyễn Văn Tâm','Trần Thị Hoa','Lý Văn Sơn'].forEach((p,j)=>push({person:p,member:'MB-SEED-R'+(j+1),account:'1903555888',hospital:hospitals[1],visit:add('2026-10-20',j*18),amount:amount(),status:j<2?'PAID':'MANUAL_REVIEW',plant:'F1'}));
 // F4: một người nộp 3 hồ sơ trong 25 ngày
 [0,11,24].forEach((d,j)=>push({person:'Phùng Văn Lợi',member:'MB-SEED-F4',account:'0711002233',hospital:hospitals[j%5],visit:add('2026-11-10',d),amount:amount(),status:j<2?'PAID':'MANUAL_REVIEW',plant:'F4'}));
 // F2: một phòng khám mới phát sinh 6 hồ sơ trong 3 tuần
 ['Tống Văn Bình','Nghiêm Thị Hà','Lò Văn Sáng','Mạc Thị Nga','Ông Văn Tài','Giáp Thị Yến'].forEach((p,j)=>push({person:p,member:'MB-SEED-S'+(j+1),account:'0881'+String(200000+j*37),hospital:'PHÒNG KHÁM TƯ NHÂN AN BÌNH',visit:add('2026-11-12',j*4),amount:amount(),status:j<5?'PAID':'MANUAL_REVIEW',plant:'F2'}));
 // ML: khai số tiền gấp ~25 lần mức thường của cơ sở (không vi phạm luật nào)
 push({person:'Đoàn Minh Quân',member:'MB-SEED-ML',account:'0451009988',hospital:hospitals[0],visit:'2026-11-28',amount:24500000,status:'MANUAL_REVIEW',plant:'ML'});
 return claims;
}

async function seed(){
 const {query}=require('../backend/db');
 await query(`SET XACT_ABORT ON;BEGIN TRANSACTION;
 IF NOT EXISTS(SELECT 1 FROM ins.AppUser WHERE Username='seed.portfolio') BEGIN
  INSERT ins.Person(FullName) VALUES(N'Danh mục hồ sơ mô phỏng');
  INSERT ins.AppUser(PersonId,Username,PasswordHash,RoleCode,IsEnabled) VALUES(SCOPE_IDENTITY(),'seed.portfolio',NULL,'CUSTOMER',0);
 END;
 IF NOT EXISTS(SELECT 1 FROM ins.Policy WHERE PolicyNumber='HD-SEED-001')
  INSERT ins.Policy(PolicyNumber,OwnerUserId,PolicyholderPersonId,EffectiveDate,ExpiryDate)
  SELECT 'HD-SEED-001',UserId,PersonId,'20250101','20271231' FROM ins.AppUser WHERE Username='seed.portfolio';
 COMMIT;`);
 const plan=buildPortfolio();let created=0;
 for(const c of plan){
  const [[row]]=await query(`SET XACT_ABORT ON;BEGIN TRANSACTION;
  DECLARE @uid bigint=(SELECT UserId FROM ins.AppUser WHERE Username='seed.portfolio'),@pid bigint=(SELECT PolicyId FROM ins.Policy WHERE PolicyNumber='HD-SEED-001'),@cid bigint,@made int=0;
  IF NOT EXISTS(SELECT 1 FROM ins.Claim WHERE ClaimNumber=@number) BEGIN
   INSERT ins.Claim(ClaimNumber,CustomerUserId,PolicyId,PolicyMemberId,WorkflowStatus,SettlementStage,CurrentDataVersion,SubmittedAt,UpdatedAt)
   VALUES(@number,@uid,@pid,NULL,@status,CASE WHEN @status='PAID' THEN 'PAID_SUCCESS' END,1,DATEADD(day,2,CAST(@visit AS datetime2(3))),DATEADD(day,6,CAST(@visit AS datetime2(3))));
   SET @cid=SCOPE_IDENTITY();
   INSERT ins.ClaimSubmission(ClaimId,SubmissionNo,DataVersion,DeclaredPolicyNumber,DeclaredMemberNumber,DeclaredFullName,TreatmentType,VisitDate,HospitalName,Province,DiagnosisText,ClaimAmount,PayeeName,BankCode,BankName,BankAccountNumber,SubmittedBy,SubmittedAt)
   VALUES(@cid,1,1,'HD-SEED-001',@member,@person,'OUTPATIENT',@visit,@hospital,N'Hà Nội',@diagnosis,@amount,@person,'SEEDBANK',N'Ngân hàng mô phỏng',@account,@uid,DATEADD(day,2,CAST(@visit AS datetime2(3))));
   SET @made=1;
  END;
  COMMIT;SELECT @made Made;`,{number:c.number,status:c.status,visit:c.visit,member:c.member,person:c.person,hospital:c.hospital,diagnosis:c.diagnosis+' (hồ sơ lịch sử mô phỏng)',amount:c.amount,account:c.account});
  created+=row?.Made||0;
 }
 console.log(`Danh mục mô phỏng: ${plan.length} hồ sơ (${created} mới). Mở Bảng điều hành để xem.`);
}

async function reset(){
 const {query}=require('../backend/db');
 const [[r]]=await query(`SET XACT_ABORT ON;BEGIN TRANSACTION;
 DECLARE @ids TABLE(ClaimId bigint);
 INSERT @ids SELECT ClaimId FROM ins.Claim WHERE ClaimNumber LIKE 'CLM-SEED-%' AND CustomerUserId=(SELECT UserId FROM ins.AppUser WHERE Username='seed.portfolio');
 DELETE s FROM ins.ClaimSubmission s JOIN @ids i ON i.ClaimId=s.ClaimId;
 DELETE c FROM ins.Claim c JOIN @ids i ON i.ClaimId=c.ClaimId;
 COMMIT;SELECT COUNT(*) Removed FROM @ids;`);
 console.log('Đã xóa '+r.Removed+' hồ sơ mô phỏng CLM-SEED-*.');
}

if(require.main===module){
 const arg=process.argv[2];
 if(arg==='--plan'){
  const {detectSignals}=require('../backend/fraud-signals'),{scorePortfolio}=require('../backend/anomaly');
  const plan=buildPortfolio(),claims=plan.map(c=>({claimId:c.number,memberId:c.member,bankAccount:'SEEDBANK:'+c.account,hospital:c.hospital,visitDate:c.visit,amount:c.amount,diseaseGroup:'NORMAL'}));
  const ml=scorePortfolio(claims);
  for(const c of claims){const s=detectSignals(c,claims.filter(x=>x.claimId!==c.claimId)).map(x=>x.code),a=ml.get(c.claimId);
   if(s.length||a.anomalous)console.log(c.claimId,plan.find(p=>p.number===c.claimId).plant||'(thường)',s.join(','),a.anomalous?'ML '+a.score:'');}
  console.log('Tổng',plan.length,'hồ sơ');
 }else(arg==='--reset'?reset():seed()).catch(e=>{console.error(e.message);process.exitCode=1;});
}
module.exports={buildPortfolio};
