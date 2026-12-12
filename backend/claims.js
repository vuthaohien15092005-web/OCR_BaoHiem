'use strict';
const crypto=require('node:crypto');
const {query}=require('./db');
const {activeFile}=require('./active-files');
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
const requiredDocs=t=>['INVOICE','COST_STATEMENT',t==='INPATIENT'?'DISCHARGE_SUMMARY':'PRESCRIPTION'];
const staff=u=>['STAFF','ASSESSOR','FINANCE','ADMIN'].includes(u.role);
const date=v=>v?String(v).slice(0,10):'';
async function policies(user){
 const sets=await query(`SELECT p.PolicyId,p.PolicyNumber,p.EffectiveDate,p.ExpiryDate,pe.FullName
 FROM ins.Policy p JOIN ins.Person pe ON pe.PersonId=p.PolicyholderPersonId WHERE p.OwnerUserId=@uid OR @all=1;
 SELECT m.PolicyId,m.MemberNumber,m.RelationshipCode,pe.FullName,pe.IdentityNumber FROM ins.PolicyMember m
 JOIN ins.Policy p ON p.PolicyId=m.PolicyId JOIN ins.Person pe ON pe.PersonId=m.PersonId WHERE p.OwnerUserId=@uid OR @all=1;`,{uid:user.id,all:staff(user)?1:0});
 return sets[0].map(p=>({id:p.PolicyNumber,start:date(p.EffectiveDate),end:date(p.ExpiryDate),owner:p.FullName,
  members:sets[1].filter(m=>m.PolicyId===p.PolicyId).map(m=>({id:m.MemberNumber,name:m.FullName,identity:m.IdentityNumber,relation:({SELF:'Bản thân',SPOUSE:'Vợ/chồng',CHILD:'Con'})[m.RelationshipCode]||m.RelationshipCode}))}));
}
async function list(user){
 const [rows,files,notices,disputedItems]=await query(`SELECT c.ClaimId,c.ClaimNumber,c.CustomerUserId,c.WorkflowStatus,c.SettlementStage,c.CurrentDataVersion,c.SubmittedAt FirstSubmittedAt,c.UpdatedAt,
 s.*,d.ActionCode,d.CustomerMessage,st.ApprovedAmount,e.AutoRoute,e.PrimaryIssueCode,e.StatusCode EvaluationStatus,
 firstPay.TrancheOneAmount,TRY_CONVERT(decimal(19,2),JSON_VALUE(paymentLog.DetailsJson,'$.pendingAmount')) PendingAmount
 FROM ins.Claim c CROSS APPLY(SELECT TOP(1) s.* FROM ins.ClaimSubmission s WHERE s.ClaimId=c.ClaimId ORDER BY SubmissionNo DESC)s
 OUTER APPLY(SELECT TOP(1) ActionCode,CustomerMessage FROM ins.StaffDecision d JOIN ins.EvaluationRun de ON de.EvaluationRunId=d.EvaluationRunId AND de.DataVersion=c.CurrentDataVersion WHERE d.ClaimId=c.ClaimId ORDER BY StaffDecisionId DESC)d
 OUTER APPLY(SELECT SUM(ApprovedAmount) ApprovedAmount FROM ins.Settlement st WHERE st.ClaimId=c.ClaimId AND st.IsCurrent=1)st
 OUTER APPLY(SELECT st.ApprovedAmount TrancheOneAmount FROM ins.PaymentAttempt pa JOIN ins.Settlement st ON st.SettlementId=pa.SettlementId
  WHERE pa.ClaimId=c.ClaimId AND pa.TrancheNo=1 AND pa.StatusCode='SUCCEEDED')firstPay
 OUTER APPLY(SELECT TOP(1) DetailsJson FROM ins.ClaimEvent log WHERE log.ClaimId=c.ClaimId AND log.EventType='TRANCHE_CONFIRMED'
  AND c.CustomerUserId=@uid ORDER BY log.ClaimEventId DESC)paymentLog
 OUTER APPLY(SELECT TOP(1) AutoRoute,PrimaryIssueCode,StatusCode FROM ins.EvaluationRun e WHERE e.ClaimId=c.ClaimId AND e.DataVersion=c.CurrentDataVersion ORDER BY EvaluationRunId DESC)e
 WHERE c.CustomerUserId=@uid OR @all=1 ORDER BY c.SubmittedAt DESC;
 SELECT c.ClaimNumber,f.DocumentFileId,f.OriginalFileName,f.MimeType,f.FileSizeBytes,f.DocumentTypeCode,CONVERT(varchar(64),f.Sha256,2) ContentHash,u.UploadId
 FROM ins.Claim c CROSS APPLY(SELECT TOP(1) SubmissionId FROM ins.ClaimSubmission WHERE ClaimId=c.ClaimId ORDER BY SubmissionNo DESC)s
 JOIN ins.SubmissionDocument sd ON sd.SubmissionId=s.SubmissionId JOIN ins.DocumentFile f ON f.DocumentFileId=sd.DocumentFileId
 LEFT JOIN ins.PortalUpload u ON u.DocumentFileId=f.DocumentFileId
 WHERE (c.CustomerUserId=@uid OR @all=1) AND ${activeFile('f','s.SubmissionId')};
 SELECT n.NotificationId,c.ClaimNumber,n.Title,n.Body,n.CreatedAt,n.ReadAt FROM ins.NotificationOutbox n
 JOIN ins.Claim c ON c.ClaimId=n.ClaimId WHERE n.ChannelCode='PORTAL' AND (n.RecipientUserId=@uid OR @all=1)
 ORDER BY n.CreatedAt;
 SELECT c.ClaimNumber,i.Instruction FROM ins.Claim c JOIN ins.SupplementRequest r ON r.ClaimId=c.ClaimId
 JOIN ins.SupplementItem i ON i.SupplementRequestId=r.SupplementRequestId
 WHERE c.CustomerUserId=@uid AND c.WorkflowStatus='PENDING_INFO' AND r.StatusCode='OPEN' AND i.IssueCode='DISPUTED_LINE'
 ORDER BY i.SupplementItemId;`,{uid:user.id,all:staff(user)?1:0});
 return rows.map(r=>{
  const type=r.WorkflowStatus==='PENDING_INFO'?'supplement':['REJECTED'].includes(r.WorkflowStatus)?'reject':['PAYMENT_SETTLEMENT','PAID'].includes(r.WorkflowStatus)?'approve':null;
  const form={policy:r.DeclaredPolicyNumber,member:r.DeclaredMemberNumber,insuredName:r.DeclaredFullName,identity:r.DeclaredIdentityNumber,
   treatment:r.TreatmentType,visitDate:date(r.VisitDate),admissionDate:date(r.AdmissionDate),dischargeDate:date(r.DischargeDate),
   hospital:r.HospitalName,province:r.Province,diagnosis:r.DiagnosisText,payee:r.PayeeName,bank:r.BankName,bankAccount:r.BankAccountNumber};
  return {id:r.ClaimNumber,version:r.CurrentDataVersion,portal:true,customerId:String(r.CustomerUserId),portalForm:form,
   portalFiles:files.filter(f=>f.ClaimNumber===r.ClaimNumber).map(f=>({id:f.UploadId||'doc-'+f.DocumentFileId,documentFileId:f.DocumentFileId,name:f.OriginalFileName,type:f.MimeType,size:f.FileSizeBytes,category:f.DocumentTypeCode,sha256:f.ContentHash?.toLowerCase()})),
   submittedAt:r.FirstSubmittedAt,updatedAt:r.UpdatedAt,name:r.DeclaredFullName,policy:r.DeclaredPolicyNumber,amount:r.ClaimAmount,workflowStatus:r.WorkflowStatus,settlementStage:r.SettlementStage,
   partiallyPaid:staff(user)&&r.TrancheOneAmount!=null&&r.WorkflowStatus!=='PAID',
   partialPayment:String(r.CustomerUserId)===String(user.id)&&r.TrancheOneAmount!=null&&r.WorkflowStatus!=='PAID'?
    {receivedAmount:r.TrancheOneAmount,pendingAmount:r.PendingAmount??0,requiredItems:disputedItems.filter(i=>i.ClaimNumber===r.ClaimNumber).map(i=>i.Instruction)}:undefined,
   evaluationSummary:staff(user)?{route:r.AutoRoute,issue:r.PrimaryIssueCode,status:r.EvaluationStatus}:undefined,
   route:'yellow',alert:'Đã tiếp nhận · chờ OCR',score:null,ocrPending:true,date:date(r.FirstSubmittedAt),time:new Date(r.FirstSubmittedAt).toLocaleTimeString('vi-VN'),
   benefit:'Chăm sóc y tế',visit:date(r.VisitDate||r.AdmissionDate).split('-').reverse().join('/'),hospital:r.HospitalName,invoice:'',ocrInvoice:'',ocrName:'',ocrDate:'',ocrAmount:null,
   duplicate:false,limit:null,missing:false,blurry:false,advanced:false,logs:[{time:r.FirstSubmittedAt,actor:'Hệ thống',text:'Hồ sơ đã được lưu vào SQL Server. Xem nhật ký xử lý trong chi tiết hồ sơ.'}],
   decision:type?{type,note:r.CustomerMessage||(r.WorkflowStatus==='PENDING_INFO'?notices.filter(n=>n.ClaimNumber===r.ClaimNumber).at(-1)?.Body:'')||'',amount:r.ApprovedAmount,label:({supplement:'Cần bổ sung',reject:'Từ chối',approve:'Đã duyệt điều kiện'})[type]}:null,
   submissionHistory:Array.from({length:Math.max(0,r.SubmissionNo-1)},()=>({})),
   notifications:notices.filter(n=>n.ClaimNumber===r.ClaimNumber).map(n=>({id:n.NotificationId,title:n.Title,message:n.Body,createdAt:n.CreatedAt,read:!!n.ReadAt}))};
 });
}
function validate(form,fileIds){
 if(!form||typeof form!=='object'||Array.isArray(form))fail('Thông tin hồ sơ không hợp lệ.');
 if(!['INPATIENT','OUTPATIENT'].includes(form.treatment))fail('Loại điều trị không hợp lệ.');
 const max={policy:50,member:50,hospital:250,province:100,diagnosis:2000,payee:150,bank:150,bankAccount:34};
 const safe={treatment:form.treatment};
 for(const [k,n] of Object.entries(max)){const s=typeof form[k]==='string'?form[k].trim():'';if(!s||s.length>n)fail('Thông tin '+k+' bị thiếu hoặc quá dài.');safe[k]=s;}
 if(!/^\d{1,34}$/.test(safe.bankAccount))fail('Số tài khoản không hợp lệ.');
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 for(const k of form.treatment==='INPATIENT'?['admissionDate','dischargeDate']:['visitDate']){
  const v=form[k];if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||Number.isNaN(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v||v>today)fail('Ngày khám/điều trị không hợp lệ.');safe[k]=v;
 }
 if(safe.dischargeDate<safe.admissionDate)fail('Ngày xuất viện phải từ ngày nhập viện trở đi.');
 if(!Array.isArray(fileIds)||fileIds.length<3||fileIds.length>15||new Set(fileIds).size!==fileIds.length||fileIds.some(id=>!uuid(id)))fail('Danh sách chứng từ không hợp lệ.');
 return safe;
}
function uuid(v){return typeof v==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);}
async function submit(user,body){
 if(user.role!=='CUSTOMER')fail('Chỉ tài khoản khách hàng được gửi hồ sơ.',403);
 const f=validate(body.form,body.fileIds);
 const replacements=body.form.documentReplacements??[];
 if(!Array.isArray(replacements)||replacements.length>body.fileIds.length||
    replacements.some(r=>!r||!body.existingId||!body.fileIds.includes(r.uploadId)||
      !Number.isSafeInteger(r.replacesFileId)||r.replacesFileId<1)||
    new Set(replacements.map(r=>r.uploadId)).size!==replacements.length||
    new Set(replacements.map(r=>r.replacesFileId)).size!==replacements.length)fail('Danh sách chứng từ thay thế không hợp lệ.');
 if(!uuid(body.requestId))fail('Mã yêu cầu không hợp lệ.');
 if(body.existingId&&!/^CLM-[\w-]{1,45}$/.test(body.existingId))fail('Mã hồ sơ không hợp lệ.');
 const claimNumber='CLM-'+new Date().toISOString().slice(0,10).replaceAll('-','')+'-'+crypto.randomBytes(6).toString('hex').toUpperCase();
 const parameters={uid:user.id,requestId:body.requestId,number:claimNumber,old:body.existingId||null,version:Number(body.version)||0,
  policy:f.policy,member:f.member,treatment:f.treatment,visit:f.visitDate||null,admission:f.admissionDate||null,discharge:f.dischargeDate||null,
  hospital:f.hospital,province:f.province,diagnosis:f.diagnosis,payee:f.payee,bank:f.bank,account:f.bankAccount,ids:JSON.stringify(body.fileIds),
  replacements:JSON.stringify(replacements)};
 let sets;
 try{sets=await query(`SET XACT_ABORT ON; BEGIN TRANSACTION;
 DECLARE @lock int; EXEC @lock=sys.sp_getapplock @Resource=@requestId,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;
 IF @lock<0 THROW 52001,'Request busy',1;
 IF EXISTS(SELECT 1 FROM ins.ClaimSubmission WHERE PortalRequestId=@requestId) BEGIN
  SELECT c.ClaimNumber FROM ins.ClaimSubmission s JOIN ins.Claim c ON c.ClaimId=s.ClaimId WHERE s.PortalRequestId=@requestId AND c.CustomerUserId=@uid; COMMIT; RETURN; END;
 DECLARE @pid bigint,@mid bigint,@name nvarchar(150),@identity varchar(30),@cid bigint,@submission bigint,@no int=1,@ver int=1;
 SELECT @pid=p.PolicyId,@mid=m.PolicyMemberId,@name=pe.FullName,@identity=pe.IdentityNumber
 FROM ins.Policy p JOIN ins.PolicyMember m ON m.PolicyId=p.PolicyId JOIN ins.Person pe ON pe.PersonId=m.PersonId
 WHERE p.PolicyNumber=@policy AND p.OwnerUserId=@uid AND m.MemberNumber=@member;
 IF @pid IS NULL THROW 52002,'Policy ownership invalid',1;
 IF @old IS NOT NULL BEGIN
  SELECT @cid=ClaimId,@ver=CurrentDataVersion+1 FROM ins.Claim WITH(UPDLOCK,HOLDLOCK)
  WHERE ClaimNumber=@old AND CustomerUserId=@uid AND WorkflowStatus='PENDING_INFO' AND CurrentDataVersion=@version AND PolicyId=@pid AND PolicyMemberId=@mid;
  IF @cid IS NULL THROW 52003,'Claim changed or not awaiting information',1;
  SELECT @no=MAX(SubmissionNo)+1 FROM ins.ClaimSubmission WHERE ClaimId=@cid;
  IF EXISTS(SELECT 1 FROM ins.PaymentAttempt WHERE ClaimId=@cid AND StatusCode IN('SUCCEEDED','CREATED','PROCESSING','UNKNOWN'))
   AND EXISTS(SELECT 1 FROM ins.ClaimSubmission s WHERE s.ClaimId=@cid AND s.SubmissionNo=@no-1 AND (
    s.TreatmentType<>@treatment
    OR ISNULL(CONVERT(varchar(10),s.VisitDate,23),'')<>ISNULL(@visit,'')
    OR ISNULL(CONVERT(varchar(10),s.AdmissionDate,23),'')<>ISNULL(@admission,'')
    OR ISNULL(CONVERT(varchar(10),s.DischargeDate,23),'')<>ISNULL(@discharge,'')
    OR s.PayeeName<>@payee OR s.BankName<>@bank OR s.BankAccountNumber<>@account))
   THROW 52011,'Locked fields changed after payment',1;
 END;
 DECLARE @files TABLE(UploadId uniqueidentifier,DocumentFileId bigint,DocumentTypeCode varchar(30));
 INSERT @files SELECT u.UploadId,u.DocumentFileId,u.DocumentTypeCode FROM ins.PortalUpload u WITH(UPDLOCK,HOLDLOCK)
 LEFT JOIN ins.DocumentFile d ON d.DocumentFileId=u.DocumentFileId
 WHERE u.UploadId IN(SELECT CONVERT(uniqueidentifier,value) FROM OPENJSON(@ids)) AND u.UserId=@uid
 AND (u.DocumentFileId IS NULL OR d.ClaimId=@cid);
 IF (SELECT COUNT(*) FROM @files)<>(SELECT COUNT(*) FROM OPENJSON(@ids)) THROW 52004,'Files missing or ownership invalid',1;
 DECLARE @replace TABLE(uploadId uniqueidentifier PRIMARY KEY,replacesFileId bigint);
 INSERT @replace SELECT uploadId,replacesFileId FROM OPENJSON(@replacements) WITH(uploadId uniqueidentifier,replacesFileId bigint);
 IF EXISTS(SELECT 1 FROM @replace r WHERE NOT EXISTS(
  SELECT 1 FROM @files f JOIN ins.DocumentFile oldFile
   ON oldFile.DocumentFileId=r.replacesFileId AND oldFile.DocumentTypeCode=f.DocumentTypeCode AND oldFile.ClaimId=@cid
  JOIN ins.SubmissionDocument sd ON sd.DocumentFileId=oldFile.DocumentFileId
  JOIN ins.ClaimSubmission s ON s.SubmissionId=sd.SubmissionId
  WHERE f.UploadId=r.uploadId AND f.DocumentFileId IS NULL AND s.SubmissionNo=@no-1
   AND ${activeFile('oldFile','s.SubmissionId')}
 )) THROW 52009,'Replacement invalid',1;
 IF EXISTS(SELECT 1 FROM @files a JOIN ins.PortalUpload ua ON ua.UploadId=a.UploadId
 JOIN @files b ON b.DocumentTypeCode<>a.DocumentTypeCode JOIN ins.PortalUpload ub ON ub.UploadId=b.UploadId AND ub.Sha256=ua.Sha256)
 THROW 52008,'Duplicate document content across types',1;
 DECLARE @active TABLE(DocumentTypeCode varchar(30),Sha256 binary(32));
 INSERT @active SELECT f.DocumentTypeCode,u.Sha256 FROM @files f JOIN ins.PortalUpload u ON u.UploadId=f.UploadId
 WHERE f.DocumentFileId IS NULL OR (
  NOT EXISTS(SELECT 1 FROM @replace r WHERE r.replacesFileId=f.DocumentFileId)
  AND EXISTS(SELECT 1 FROM ins.DocumentFile prior
   JOIN ins.SubmissionDocument sd ON sd.DocumentFileId=prior.DocumentFileId
   JOIN ins.ClaimSubmission s ON s.SubmissionId=sd.SubmissionId
   WHERE prior.DocumentFileId=f.DocumentFileId AND s.SubmissionNo=@no-1 AND ${activeFile('prior','s.SubmissionId')}));
 IF EXISTS(SELECT 1 FROM @active GROUP BY DocumentTypeCode,Sha256 HAVING COUNT(*)>1)
  THROW 52010,'Identical active documents',1;
 IF (SELECT COUNT(*) FROM @active)<>(SELECT COUNT(*) FROM @files f
  WHERE NOT EXISTS(SELECT 1 FROM @replace r WHERE r.replacesFileId=f.DocumentFileId))
 OR EXISTS(SELECT 1 FROM @active WHERE DocumentTypeCode NOT IN('INVOICE','COST_STATEMENT',CASE WHEN @treatment='INPATIENT' THEN 'DISCHARGE_SUMMARY' ELSE 'PRESCRIPTION' END))
 OR EXISTS(SELECT DocumentTypeCode FROM @active GROUP BY DocumentTypeCode HAVING COUNT(*)>5)
 OR NOT EXISTS(SELECT 1 FROM @active WHERE DocumentTypeCode='INVOICE')
 OR NOT EXISTS(SELECT 1 FROM @active WHERE DocumentTypeCode='COST_STATEMENT')
 OR NOT EXISTS(SELECT 1 FROM @active WHERE DocumentTypeCode=CASE WHEN @treatment='INPATIENT' THEN 'DISCHARGE_SUMMARY' ELSE 'PRESCRIPTION' END)
 THROW 52005,'Required documents invalid',1;
 IF @cid IS NOT NULL AND EXISTS(
  SELECT 1 FROM ins.ClaimSubmission s WHERE s.ClaimId=@cid AND s.SubmissionNo=@no-1
  AND s.TreatmentType=@treatment AND ISNULL(CONVERT(varchar(10),s.VisitDate,23),'')=ISNULL(@visit,'')
  AND ISNULL(CONVERT(varchar(10),s.AdmissionDate,23),'')=ISNULL(@admission,'')
  AND ISNULL(CONVERT(varchar(10),s.DischargeDate,23),'')=ISNULL(@discharge,'')
  AND s.HospitalName=@hospital AND s.Province=@province AND s.DiagnosisText=@diagnosis
  AND s.PayeeName=@payee AND s.BankName=@bank AND s.BankAccountNumber=@account)
 AND NOT EXISTS(SELECT DocumentFileId FROM @files EXCEPT SELECT sd.DocumentFileId FROM ins.SubmissionDocument sd JOIN ins.ClaimSubmission s ON s.SubmissionId=sd.SubmissionId WHERE s.ClaimId=@cid AND s.SubmissionNo=@no-1)
 AND NOT EXISTS(SELECT sd.DocumentFileId FROM ins.SubmissionDocument sd JOIN ins.ClaimSubmission s ON s.SubmissionId=sd.SubmissionId WHERE s.ClaimId=@cid AND s.SubmissionNo=@no-1 EXCEPT SELECT DocumentFileId FROM @files)
 THROW 52003,'Claim changed or no information updated',1;
 IF @cid IS NULL BEGIN
  INSERT ins.Claim(ClaimNumber,CustomerUserId,PolicyId,PolicyMemberId,WorkflowStatus,SubmittedAt)
  VALUES(@number,@uid,@pid,@mid,'SUBMITTED',SYSUTCDATETIME()); SET @cid=SCOPE_IDENTITY();
 END ELSE UPDATE ins.Claim SET WorkflowStatus='SUBMITTED',SettlementStage=NULL,CurrentDataVersion=@ver,UpdatedAt=SYSUTCDATETIME() WHERE ClaimId=@cid;
 INSERT ins.ClaimSubmission(ClaimId,SubmissionNo,DataVersion,DeclaredPolicyNumber,DeclaredMemberNumber,DeclaredFullName,DeclaredIdentityNumber,
 TreatmentType,VisitDate,AdmissionDate,DischargeDate,HospitalName,Province,DiagnosisText,ClaimAmount,PayeeName,BankCode,BankName,BankAccountNumber,SubmittedBy,PortalRequestId)
 VALUES(@cid,@no,@ver,@policy,@member,@name,@identity,@treatment,@visit,@admission,@discharge,@hospital,@province,@diagnosis,NULL,@payee,'OTHER',@bank,@account,@uid,@requestId);
 SET @submission=SCOPE_IDENTITY();
 DECLARE @upload uniqueidentifier,@file bigint;
 DECLARE uploads CURSOR LOCAL FAST_FORWARD FOR SELECT UploadId FROM @files WHERE DocumentFileId IS NULL;
 OPEN uploads; FETCH NEXT FROM uploads INTO @upload;
 WHILE @@FETCH_STATUS=0 BEGIN
  INSERT ins.DocumentFile(ClaimId,DocumentTypeCode,OriginalFileName,StorageKey,MimeType,FileSizeBytes,Sha256,UploadedBy,ReplacesFileId)
  SELECT @cid,u.DocumentTypeCode,u.OriginalFileName,u.StorageKey,u.MimeType,u.FileSizeBytes,u.Sha256,@uid,r.replacesFileId
  FROM ins.PortalUpload u LEFT JOIN @replace r ON r.uploadId=u.UploadId WHERE u.UploadId=@upload;
  SET @file=SCOPE_IDENTITY(); UPDATE ins.PortalUpload SET DocumentFileId=@file WHERE UploadId=@upload;
  FETCH NEXT FROM uploads INTO @upload;
 END; CLOSE uploads; DEALLOCATE uploads;
 INSERT ins.SubmissionDocument(SubmissionId,DocumentFileId,ClaimId)
 SELECT @submission,u.DocumentFileId,@cid FROM ins.PortalUpload u JOIN @files f ON f.UploadId=u.UploadId;
 UPDATE ins.SupplementRequest SET StatusCode='RESPONDED',ResponseSubmissionId=@submission,RespondedAt=SYSUTCDATETIME() WHERE ClaimId=@cid AND StatusCode='OPEN';
 INSERT ins.ClaimEvent(ClaimId,ActorUserId,EventType,ToStatus,ReferenceType,ReferenceId)
 VALUES(@cid,@uid,CASE WHEN @old IS NULL THEN 'CUSTOMER_SUBMITTED' ELSE 'CUSTOMER_RESUBMITTED' END,'SUBMITTED','ClaimSubmission',@submission);
 SELECT ClaimNumber FROM ins.Claim WHERE ClaimId=@cid; COMMIT;`,parameters);}
 catch(e){if(/Locked fields changed after payment/.test(e.message))fail('Hồ sơ đã có khoản chi trả nên không thể thay đổi loại điều trị, ngày khám/điều trị hoặc thông tin tài khoản nhận tiền.',409);if(/Identical active documents/.test(e.message))fail('Có tệp trùng nội dung trong cùng loại chứng từ. Vui lòng chỉ giữ một bản.',409);if(/Replacement invalid/.test(e.message))fail('Chứng từ cần thay thế không còn hợp lệ. Vui lòng tải lại hồ sơ.',409);if(/Duplicate document content/.test(e.message))fail('Cùng một tệp đang được dùng ở nhiều loại chứng từ. Vui lòng tải đúng hóa đơn, bảng kê và đơn thuốc/giấy ra viện riêng cho từng mục.',409);if(/Policy ownership|Claim changed|Files missing|Required documents/.test(e.message))fail('Hợp đồng, trạng thái hoặc chứng từ không còn hợp lệ. Vui lòng tải lại dữ liệu.',409);throw e;}
 if(!sets[0]?.[0])fail('Mã yêu cầu đã được sử dụng.',409);
 return sets[0][0].ClaimNumber;
}
module.exports={policies,list,submit,staff,uuid,fail,requiredDocs};
