'use strict';
// Cảnh báo trục lợi (luật F1–F4 + học máy Isolation Forest) và bảng điều hành cho quản lý.
// Chỉ đọc dữ liệu. Không thay đổi trạng thái hồ sơ: cảnh báo chỉ hỗ trợ nhân viên thẩm định.
const {query}=require('./db');
const {staff,fail}=require('./claims');
const {detectSignals}=require('./fraud-signals');
const {scorePortfolio,FEATURES}=require('./anomaly');

const CACHE_MS=30000;
let cache=null;
function parseList(v){try{const x=JSON.parse(v||'[]');return Array.isArray(x)?x:[];}catch{return [];}}
function authorize(user){if(!staff(user))fail('Chỉ nhân viên được xem cảnh báo trục lợi.',403);}

async function portfolio(){
 if(cache&&Date.now()-cache.at<CACHE_MS)return cache.data;
 const [rows]=await query(`SELECT c.ClaimId,c.ClaimNumber,c.WorkflowStatus,c.SubmittedAt,
 COALESCE(CONVERT(varchar(20),c.PolicyMemberId),s.DeclaredMemberNumber) MemberKey,s.DeclaredFullName,
 s.BankCode+':'+s.BankAccountNumber BankKey,s.HospitalName,CONVERT(char(10),COALESCE(s.VisitDate,s.AdmissionDate),23) EventDate,
 CONVERT(char(10),m.CoverageStart,23) CoverageStart,COALESCE(NULLIF(s.ClaimAmount,0),inv.InvoiceTotal) ClaimAmount,s.TreatmentType,COALESCE(w.WaitingClass,'COMMON') WaitingClass,q.QrMismatch
 FROM ins.Claim c
 CROSS APPLY(SELECT TOP(1) * FROM ins.ClaimSubmission x WHERE x.ClaimId=c.ClaimId ORDER BY x.SubmissionNo DESC)s
 LEFT JOIN ins.PolicyMember m ON m.PolicyMemberId=c.PolicyMemberId
 OUTER APPLY(SELECT TOP(1) rd.WaitingClass FROM ins.ExtractionRun er JOIN ins.ExtractedField ef ON ef.ExtractionRunId=er.ExtractionRunId
  JOIN ins.RuleDisease rd ON rd.DiseaseCode=ef.NormalizedValue WHERE er.ClaimId=c.ClaimId AND ef.FieldCode='ICD10_CODE' ORDER BY er.ExtractionRunId DESC,rd.RuleSetId DESC)w
 OUTER APPLY(SELECT TOP(1) JSON_QUERY(er.RawResultJson,'$.qr.mismatched') QrMismatch FROM ins.SubmissionDocument sd
  CROSS APPLY(SELECT TOP(1) * FROM ins.ExtractionRun x WHERE x.DocumentFileId=sd.DocumentFileId ORDER BY x.ExtractionRunId DESC)er
  WHERE sd.SubmissionId=s.SubmissionId AND er.StatusCode='SUCCEEDED' AND TRY_CONVERT(int,JSON_VALUE(er.RawResultJson,'$.qr.mismatchCount'))>0)q
 -- Khách hàng không nhập số tiền yêu cầu (ClaimAmount để trống): lấy tổng tiền OCR đọc trên hóa đơn,
 -- ưu tiên giá trị nhân viên đã sửa. Chưa có kết quả OCR thì để trống (mô hình coi là chưa xác định, không phải 0 đồng).
 OUTER APPLY(SELECT SUM(TRY_CONVERT(decimal(19,2),COALESCE(fc.NewValue,ef.NormalizedValue))) InvoiceTotal
  FROM ins.SubmissionDocument sd JOIN ins.DocumentFile d ON d.DocumentFileId=sd.DocumentFileId AND d.DocumentTypeCode='INVOICE'
  CROSS APPLY(SELECT TOP(1) x.ExtractionRunId FROM ins.ExtractionRun x WHERE x.DocumentFileId=sd.DocumentFileId AND x.StatusCode='SUCCEEDED' ORDER BY x.ExtractionRunId DESC)er
  JOIN ins.ExtractedField ef ON ef.ExtractionRunId=er.ExtractionRunId AND ef.FieldCode='TOTAL_AMOUNT' AND ef.OccurrenceNo=1 AND ef.ValueStatus<>'INVALID'
  OUTER APPLY(SELECT TOP(1) NewValue FROM ins.FieldCorrection WHERE ExtractedFieldId=ef.ExtractedFieldId ORDER BY FieldCorrectionId DESC)fc
  WHERE sd.SubmissionId=s.SubmissionId)inv
 WHERE c.WorkflowStatus<>'DRAFT'`);
 const claims=rows.map(r=>({claimId:r.ClaimNumber,memberId:r.MemberKey,bankAccount:r.BankKey,hospital:String(r.HospitalName||'').trim().toLocaleUpperCase('vi'),
  visitDate:r.EventDate,policyEffectiveDate:r.CoverageStart,diseaseGroup:r.WaitingClass==='SPECIAL'?'SPECIAL':'NORMAL',amount:Number(r.ClaimAmount)>0?Number(r.ClaimAmount):null,
  name:r.DeclaredFullName,status:r.WorkflowStatus,submittedAt:r.SubmittedAt,treatment:r.TreatmentType,qrMismatches:parseList(r.QrMismatch)}));
 const ml=scorePortfolio(claims);
 const data={claims,ml,byId:new Map(claims.map(c=>[c.claimId,c]))};
 cache={at:Date.now(),data};
 return data;
}

function assess(data,claim){
 const history=data.claims.filter(c=>c.claimId!==claim.claimId);
 return {signals:detectSignals(claim,history),anomaly:data.ml.get(claim.claimId)||null};
}

async function forClaim(user,number){
 authorize(user);
 const data=await portfolio(),claim=data.byId.get(number);
 if(!claim)return {available:false,signals:[],anomaly:null,portfolioSize:data.claims.length};
 const {signals,anomaly}=assess(data,claim);
 return {available:true,signals,anomaly,portfolioSize:data.claims.length,model:{name:'Isolation Forest',features:FEATURES.map(f=>f[1]),threshold:.65}};
}

async function dashboard(user){
 authorize(user);
 const data=await portfolio();
 const sets=await query(`SELECT WorkflowStatus,COUNT(*) Claims FROM ins.Claim c WHERE c.WorkflowStatus<>'DRAFT' GROUP BY WorkflowStatus;
 SELECT AutoRoute,COUNT(*) Claims FROM(SELECT e.AutoRoute,ROW_NUMBER() OVER(PARTITION BY e.ClaimId ORDER BY e.EvaluationRunId DESC) rn FROM ins.EvaluationRun e WHERE e.AutoRoute IS NOT NULL)x WHERE rn=1 GROUP BY AutoRoute;
 SELECT COUNT(DISTINCT ClaimId) Supplemented FROM ins.SupplementRequest;
 SELECT COUNT(*) Runs,AVG(CAST(DATEDIFF(millisecond,StartedAt,CompletedAt) AS float))/1000 AvgSeconds,AVG(ConfidenceScore) AvgConfidence,
 SUM(CASE WHEN TRY_CONVERT(int,JSON_VALUE(RawResultJson,'$.ai.changedWords'))>0 THEN 1 ELSE 0 END) AiDocs,
 SUM(COALESCE(TRY_CONVERT(int,JSON_VALUE(RawResultJson,'$.ai.changedWords')),0)) AiWords
 FROM ins.ExtractionRun WHERE StatusCode='SUCCEEDED';
 SELECT COUNT(DISTINCT p.ClaimId) PaidClaims,SUM(s.ApprovedAmount) PaidAmount FROM ins.PaymentAttempt p JOIN ins.Settlement s ON s.SettlementId=p.SettlementId WHERE p.StatusCode='SUCCEEDED';
 SELECT CONVERT(char(10),DATEADD(hour,7,SubmittedAt),23) Day,COUNT(*) Claims FROM ins.Claim WHERE SubmittedAt>=DATEADD(day,-30,SYSUTCDATETIME()) GROUP BY CONVERT(char(10),DATEADD(hour,7,SubmittedAt),23) ORDER BY Day;`);
 const flagged=[];
 let rulesCount=0,mlCount=0;
 for(const claim of data.claims){
  const {signals,anomaly}=assess(data,claim);
  if(signals.length)rulesCount++;
  if(anomaly?.anomalous)mlCount++;
  if(signals.length||anomaly?.anomalous)flagged.push({claimNumber:claim.claimId,name:claim.name,status:claim.status,amount:claim.amount,hospital:claim.hospital,
   visitDate:claim.visitDate,codes:signals.map(s=>s.code),reasons:signals.map(s=>s.reason),score:anomaly?.score??null,anomalous:!!anomaly?.anomalous,topFactors:anomaly?.topFactors||[]});
 }
 flagged.sort((a,b)=>(b.codes.length+(b.anomalous?1:0))-(a.codes.length+(a.anomalous?1:0))||(b.score||0)-(a.score||0));
 const amountByStatus=new Map();for(const c of data.claims)amountByStatus.set(c.status,(amountByStatus.get(c.status)||0)+(c.amount||0));
 const statusRows=sets[0].map(r=>({...r,Amount:amountByStatus.get(r.WorkflowStatus)||0})),total=statusRows.reduce((s,r)=>s+r.Claims,0);
 const ocrRow=sets[3][0]||{},paid=sets[4][0]||{};
 return {generatedAt:new Date().toISOString(),totals:{claims:total,claimedAmount:statusRows.reduce((s,r)=>s+Number(r.Amount||0),0),paidClaims:paid.PaidClaims||0,paidAmount:Number(paid.PaidAmount||0)},
  byStatus:statusRows.map(r=>({status:r.WorkflowStatus,claims:r.Claims,amount:Number(r.Amount||0)})),
  autoRoutes:sets[1].map(r=>({route:r.AutoRoute,claims:r.Claims})),
  supplementRate:total?Math.round(sets[2][0].Supplemented/total*1000)/10:0,
  ocr:{runs:ocrRow.Runs||0,avgSeconds:ocrRow.AvgSeconds==null?null:Math.round(ocrRow.AvgSeconds*100)/100,avgConfidence:ocrRow.AvgConfidence==null?null:Math.round(ocrRow.AvgConfidence*10)/10,aiDocs:ocrRow.AiDocs||0,aiWords:ocrRow.AiWords||0},
  daily:sets[5].map(r=>({day:r.Day,claims:r.Claims})),
  fraud:{portfolioSize:data.claims.length,rulesCount,mlCount,mlReady:data.claims.length>=30,flagged:flagged.slice(0,50)}};
}

function invalidate(){cache=null;}
module.exports={forClaim,dashboard,invalidate,portfolio};
