'use strict';

const crypto=require('node:crypto');
const {activeFile,effectiveFields}=require('./active-files');
const {invoiceBills}=require('./rule-logic');
const {classifyLine}=require('./benefit');

const lockedDecision=line=>line.ConfirmedBy!=null&&['COVERED','EXCLUDED'].includes(line.Category);
const snapshotLine=line=>Object.fromEntries([
 'LineNo','SourceExtractedLineItemId','Description','Quantity','UnitPrice','LineAmount',
 'SuggestedCategory','Category','Reason','ConfirmedBy','ConfirmedAt',
].map(field=>[field,line[field]??null]));
const sourceKey=lines=>crypto.createHash('sha256').update(JSON.stringify(lines)).digest('hex');
const description=line=>String(line.Description??'').normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase();
const lineValues=line=>[description(line),line.Quantity,line.UnitPrice,line.LineAmount];
const lineKey=line=>JSON.stringify(lineValues(line));
const unconfirm=line=>({...line,ConfirmedBy:null,ConfirmedAt:null});
const evidenceId=line=>line.ExtractedLineItemId??line.SourceExtractedLineItemId;

function matchEvidence(source,prior,criteria){
 const available=new Set(source),pending=new Set(prior),matched=new Map();
 for(const matches of criteria){
  for(const line of pending){
   const candidates=[...available].filter(row=>matches(line,row));
   if(candidates.length!==1||[...pending].filter(other=>matches(other,candidates[0])).length!==1)continue;
   matched.set(line,candidates[0]);
   available.delete(candidates[0]);
   pending.delete(line);
  }
 }
 return {open:[...available],pending:[...pending],matched};
}

const sameExtraction=(a,b)=>evidenceId(a)===evidenceId(b);
const sameDescription=(a,b)=>description(a)&&description(a)===description(b);
function suggested(line,no,keywords){
 const {suggestedCategory,reason}=classifyLine(line.Description,keywords);
 return {...line,LineNo:no,SourceExtractedLineItemId:line.ExtractedLineItemId,
  SuggestedCategory:suggestedCategory,Category:suggestedCategory,Reason:reason};
}

function mergeDraft(saved,prior,incoming,keywords,next){
 const byId=new Map(prior.map(line=>[evidenceId(line),line]));
 const previous=[...prior,...saved.filter(line=>line.SourceExtractedLineItemId!=null&&!byId.has(evidenceId(line)))];
 const {matched,open}=matchEvidence(incoming,previous,[
  sameExtraction,
  (a,b)=>a.DocumentFileId===b.DocumentFileId&&a.SourceLineNo===b.SourceLineNo&&lineKey(a)===lineKey(b),
  (a,b)=>lineKey(a)===lineKey(b),
  sameDescription,
 ]);
 const currentById=new Map([...matched].map(([a,b])=>[evidenceId(a),b]));
 const review=[];
 const rows=saved.map(line=>{
  const original=byId.get(evidenceId(line)),current=currentById.get(evidenceId(line));
  if(line.SourceExtractedLineItemId==null)return line;
  if(current&&lineKey(current)===lineKey(original??line))
   return {...line,SourceExtractedLineItemId:evidenceId(current)};
  review.push('OCR đã thay đổi dòng '+line.LineNo+'. Hãy kiểm tra chứng từ và xác nhận lại.');
  const originalDraft=original&&suggested(original,line.LineNo,keywords);
  const untouched=originalDraft&&line.ConfirmedBy==null&&lineKey(original)===lineKey(line)&&
   originalDraft.Category===line.Category&&originalDraft.Reason===line.Reason;
  if(untouched&&current)return suggested(current,line.LineNo,keywords);
  return unconfirm({...line,SourceExtractedLineItemId:evidenceId(current??line)});
 });
 return {rows:[...rows,...open.map(line=>suggested(line,++next,keywords))],review};
}

function statementOverlap(source){
 const pages=Map.groupBy(source.filter(row=>row.DocumentTypeCode==='COST_STATEMENT'&&description(row)&&row.LineAmount!=null),
  row=>JSON.stringify([description(row),row.LineAmount]));
 const names=new Set();
 for(const rows of pages.values()){
  if(new Set(rows.map(row=>row.DocumentFileId)).size>1)
   for(const row of rows)names.add(row.OriginalFileName);
 }
 return names.size?['Có dòng chi phí giống nhau trên nhiều ảnh bảng kê ('+[...names].join(', ')+'). Hãy đối chiếu các trang và xóa dòng trùng trước khi chi trả.']:[];
}

async function loadLines(run,params,finalized){
 const [saved,source,fields,keywords,[paid],[draft]]=await run(`
  SELECT a.*,f.DocumentTypeCode SourceDocumentType FROM ins.ClaimLineAssessment a
  LEFT JOIN ins.ExtractedLineItem i ON i.ExtractedLineItemId=a.SourceExtractedLineItemId
  LEFT JOIN ins.ExtractionRun e ON e.ExtractionRunId=i.ExtractionRunId
  LEFT JOIN ins.DocumentFile f ON f.DocumentFileId=e.DocumentFileId
  WHERE a.ClaimId=@cid AND a.DataVersion=@version ORDER BY a.[LineNo];
  DECLARE @sid bigint=(SELECT TOP(1) SubmissionId FROM ins.ClaimSubmission WHERE ClaimId=@cid AND DataVersion=@version ORDER BY SubmissionNo DESC);
  SELECT f.DocumentFileId,f.DocumentTypeCode,f.OriginalFileName,i.ExtractedLineItemId,i.[LineNo] SourceLineNo,i.Description,i.Quantity,i.UnitPrice,i.LineAmount
  FROM ins.SubmissionDocument sd JOIN ins.DocumentFile f ON f.DocumentFileId=sd.DocumentFileId
  OUTER APPLY(SELECT TOP(1) ExtractionRunId,StatusCode FROM ins.ExtractionRun WHERE DocumentFileId=f.DocumentFileId ORDER BY ExtractionRunId DESC)e
  LEFT JOIN ins.ExtractedLineItem i ON i.ExtractionRunId=e.ExtractionRunId AND e.StatusCode='SUCCEEDED'
  WHERE sd.SubmissionId=@sid AND f.DocumentTypeCode IN('COST_STATEMENT','INVOICE') AND ${activeFile('f','@sid')}
  ORDER BY f.DocumentFileId,i.[LineNo];
  ${effectiveFields};
  SELECT Keyword,Reason FROM ins.BenefitExclusionKeyword ORDER BY Keyword;
  SELECT e.EvaluationRunId,e.DataVersion,st.ApprovedAmount,ev.DetailsJson
  FROM ins.PaymentAttempt p JOIN ins.Settlement st ON st.SettlementId=p.SettlementId
  JOIN ins.StaffDecision d ON d.StaffDecisionId=st.ConditionDecisionId
  JOIN ins.EvaluationRun e ON e.EvaluationRunId=d.EvaluationRunId
  OUTER APPLY(SELECT TOP(1) DetailsJson FROM ins.ClaimEvent WHERE ClaimId=@cid AND EventType='TRANCHE_CONFIRMED'
   AND TRY_CONVERT(bigint,JSON_VALUE(DetailsJson,'$.result.paymentAttemptId'))=p.PaymentAttemptId
   AND TRY_CONVERT(bigint,JSON_VALUE(DetailsJson,'$.result.settlementId'))=st.SettlementId
   AND TRY_CONVERT(decimal(19,2),JSON_VALUE(DetailsJson,'$.result.amount'))=st.ApprovedAmount ORDER BY ClaimEventId DESC)ev
  WHERE p.ClaimId=@cid AND p.TrancheNo=1 AND p.StatusCode='SUCCEEDED';
  SELECT TOP(1) DetailsJson FROM ins.ClaimEvent WHERE ClaimId=@cid AND EventType='BILL_DRAFT_PREPARED'
   AND TRY_CONVERT(int,JSON_VALUE(DetailsJson,'$.version'))=@version ORDER BY ClaimEventId DESC;`,params);
 const baseline=paid?.DetailsJson?JSON.parse(paid.DetailsJson).billBasis:null;
 const proof=baseline?.version===paid?.DataVersion&&baseline?.evaluationId===paid?.EvaluationRunId&&
  typeof baseline?.sourceKey==='string'&&Array.isArray(baseline?.lines)&&
  baseline.lines.some(line=>lockedDecision(line)&&line.Category==='COVERED');
 if(paid&&!proof)return {lines:saved.map(line=>({...line,Locked:true})),keywords,
  issue:'Cần kiểm tra thủ công: không xác minh được các dòng dùng để tính khoản chi trả đợt 1.'};
 const locked=(baseline?.lines??[]).filter(lockedDecision);
 const frozen=new Map(locked.map(line=>[line.LineNo,line]));
 const markLocked=line=>({...line,Locked:frozen.has(line.LineNo)});
 if(finalized)return {lines:saved.map(markLocked),keywords,changed:false};

 const byFile=Map.groupBy(source,row=>row.DocumentFileId);
 const statements=source.some(row=>row.DocumentTypeCode==='COST_STATEMENT');
 const selected=statements?source.filter(row=>row.DocumentTypeCode==='COST_STATEMENT'):invoiceBills(
  [...byFile.keys()].map(DocumentFileId=>({DocumentFileId,fields:fields.filter(f=>f.DocumentFileId===DocumentFileId)}))
 ).flatMap(bill=>bill.pages.map(page=>byFile.get(page.DocumentFileId))
  .sort((a,b)=>b.filter(row=>row.ExtractedLineItemId).length-a.filter(row=>row.ExtractedLineItemId).length)[0]);
 const evidence=selected.filter(row=>row.ExtractedLineItemId!=null);
 const fingerprint=sourceKey(selected.map(row=>[row.DocumentFileId,row.DocumentTypeCode,lineValues(row)]));
 const overlap=statementOverlap(evidence);
 const previous=draft?JSON.parse(draft.DetailsJson):null;
 const sameSource=previous?.sourceKey===fingerprint&&previous?.paidEvaluationId===(paid?.EvaluationRunId??null);
 const currentPaidVersion=paid?.DataVersion===params.version;
 const sameBillSource=baseline?.sourceKey===fingerprint;
 const missingFrozen=locked.some(line=>{
  const current=saved.find(row=>row.LineNo===line.LineNo);
  return !current||JSON.stringify(snapshotLine(current))!==JSON.stringify(snapshotLine(line));
 });
 if(!missingFrozen&&(sameSource||currentPaidVersion&&previous?.sourceKey===fingerprint&&sameBillSource))
  return {lines:saved.map(markLocked),keywords,sourceKey:fingerprint,ambiguous:previous.ambiguous,
   reviewNotes:[...overlap,...(previous.review??[])],changed:false};

 let ambiguous=sameSource&&previous.ambiguous,open,review=previous?.review??[];
 if(currentPaidVersion&&(sameSource||sameBillSource)){
  // During the paid version a repair restores only the frozen decisions.
  open=saved.filter(line=>!frozen.has(line.LineNo));
 }else if(sameBillSource&&!previous){
  open=baseline.lines.filter(line=>!lockedDecision(line)).map(unconfirm);
 }else{
  const unlocked=matchEvidence(evidence,locked,[sameExtraction,
   (a,b)=>sameDescription(a,b)&&a.LineAmount===b.LineAmount,sameDescription]);
  ambiguous=unlocked.pending.length>0||[...unlocked.matched].some(([a,b])=>a.LineAmount!==b.LineAmount);
  const oldOpen=(baseline?.lines??[]).filter(line=>!lockedDecision(line));
  if(previous||!paid&&saved.length){
   const prior=(previous?.evidence??[]).filter(line=>!locked.some(old=>sameExtraction(old,line)));
   const merged=mergeDraft(saved.filter(line=>!frozen.has(line.LineNo)),prior,unlocked.open,keywords,
    Math.max(0,...saved.map(line=>line.LineNo),...frozen.keys()));
   open=merged.rows;
   review=[...new Set([...review,...merged.review])];
  }else{
   const mapped=matchEvidence(unlocked.open,oldOpen,[sameExtraction,sameDescription]);
   let lineNo=Math.max(0,...(baseline?.lines??[]).map(line=>line.LineNo));
   open=[...mapped.pending.filter(line=>line.SourceExtractedLineItemId==null).map(unconfirm),
    ...[...mapped.matched].map(([old,line])=>suggested(line,old.LineNo,keywords)),
    ...mapped.open.map(line=>suggested(line,++lineNo,keywords))];
   review=mapped.pending.filter(line=>line.SourceExtractedLineItemId!=null)
    .map(line=>'Dòng nghi vấn trước đây chưa ghép được với OCR mới: '+line.Description+' ('+line.LineAmount+' ₫).');
  }
 }
 const rows=[...locked,...open].sort((a,b)=>a.LineNo-b.LineNo);
 const documentTypes=new Map(source.map(row=>[row.ExtractedLineItemId,row.DocumentTypeCode]));
 return {lines:rows.map(line=>({...snapshotLine(line),SourceDocumentType:documentTypes.get(line.SourceExtractedLineItemId),Locked:frozen.has(line.LineNo)})),
  keywords,sourceKey:fingerprint,ambiguous,reviewNotes:[...overlap,...review],changed:true,
  draftData:{rows:rows.map(snapshotLine),details:{version:params.version,sourceKey:fingerprint,evidence,paidEvaluationId:paid?.EvaluationRunId??null,ambiguous,review}}};
}

async function persistDraft(run,params,draft){
 if(!draft?.changed||!draft.draftData)return;
 await run(`
  DELETE ins.ClaimLineAssessment WHERE ClaimId=@cid AND DataVersion=@version;
  INSERT ins.ClaimLineAssessment(ClaimId,DataVersion,[LineNo],SourceExtractedLineItemId,Description,Quantity,UnitPrice,LineAmount,SuggestedCategory,Category,Reason,ConfirmedBy,ConfirmedAt)
  SELECT @cid,@version,[LineNo],SourceExtractedLineItemId,Description,Quantity,UnitPrice,LineAmount,SuggestedCategory,Category,Reason,ConfirmedBy,ConfirmedAt
  FROM OPENJSON(@rows) WITH([LineNo] int,SourceExtractedLineItemId bigint,Description nvarchar(1000),
   Quantity decimal(18,4),UnitPrice decimal(19,2),LineAmount decimal(19,2),
   SuggestedCategory varchar(10),Category varchar(10),Reason nvarchar(1000),ConfirmedBy bigint,ConfirmedAt datetime2(3));
  INSERT ins.ClaimEvent(ClaimId,ActorUserId,EventType,FromStatus,ToStatus,DetailsJson)
   SELECT @cid,@actor,'BILL_DRAFT_PREPARED',WorkflowStatus,WorkflowStatus,@details FROM ins.Claim WHERE ClaimId=@cid;`,
  {...params,rows:JSON.stringify(draft.draftData.rows),details:JSON.stringify(draft.draftData.details)});
}

module.exports={loadLines,persistDraft,snapshotLine};
