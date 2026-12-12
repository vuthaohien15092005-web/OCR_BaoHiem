'use strict';

const assert = require('node:assert/strict');
const {classifyLine, computeBenefit} = require('./benefit');

let checks = 0;
function check(name, actual, expected) {
 assert.deepEqual(actual, expected, name);
 checks++;
}

const lines = [
 {lineAmount: 500000, category: 'COVERED', confirmedBy: 1},
 {lineAmount: 1200000, category: 'COVERED', confirmedBy: 1},
 {lineAmount: 300000, category: 'EXCLUDED', confirmedBy: 1},
];
const input = {lines, invoiceTotal: 2000000, coPayPercent: 20, perVisitLimit: 3000000, annualRemaining: 20000000};
check('E2.1: co-pay and exclusions', computeBenefit(input), {
 coveredCost: 1700000, excludedCost: 300000, disputedCost: 0, benefit: 1360000,
 trancheAmount: 1360000, patientShareSoFar: 640000, blocked: false, reasons: [], calculationBase: 2000000, flags: [],
});

const disputed = {...input, lines: [lines[0], {...lines[1], category: 'UNCERTAIN'}, lines[2]]};
check('E2.2: uncertain cost remains unallocated', computeBenefit(disputed), {
 coveredCost: 500000, excludedCost: 300000, disputedCost: 1200000, benefit: 400000,
 trancheAmount: 400000, patientShareSoFar: 400000, blocked: false, reasons: [], calculationBase: 2000000, flags: [],
});
check('E2.3: visit cap after co-pay', computeBenefit({...input, perVisitLimit: 1000000}).benefit, 1000000);

for (const [lineAmount, calculationBase, benefit] of [[4795530,4795530,3836424],[4797000,4796000,3836800]]) {
 const rounded = computeBenefit({...input, lines:[{...lines[0],lineAmount}], invoiceTotal:4796000, perVisitLimit:10000000});
 check('E2.6: rounded invoice uses the lower total', {calculationBase:rounded.calculationBase,benefit:rounded.benefit,flags:rounded.flags,blocked:rounded.blocked},
  {calculationBase,benefit,flags:['ROUNDING'],blocked:false});
}
check('Rounding requires a multiple of 1000', computeBenefit({...input,invoiceTotal:2000001}).blocked, true);
check('Rounding rejects discrepancies over 1000', computeBenefit({...input,invoiceTotal:2002000}).blocked, true);
const roundedDraft = computeBenefit({...input,lines:[{lineAmount:2001000,confirmedBy:null}]});
check('Rounding preserves the original disputed amount', {
 disputedCost:roundedDraft.disputedCost,patientShareSoFar:roundedDraft.patientShareSoFar,
}, {disputedCost:2001000,patientShareSoFar:0});

const mismatch = computeBenefit({...input, invoiceTotal: 2100000});
check('E2.4: unreconciled invoice is entirely disputed', {
 blocked: mismatch.blocked, benefit: mismatch.benefit, trancheAmount: mismatch.trancheAmount,
 disputedCost: mismatch.disputedCost, patientShareSoFar: mismatch.patientShareSoFar, reasons: mismatch.reasons.length,
}, {blocked: true, benefit: 0, trancheAmount: 0, disputedCost: 2100000, patientShareSoFar: 0, reasons: 1});

const failed = computeBenefit({...input, claimLevelPass: false});
check('E2.5: claim-level failure blocks payment', {
 blocked: failed.blocked, trancheAmount: failed.trancheAmount, reasons: failed.reasons.length,
}, {blocked: true, trancheAmount: 0, reasons: 1});
check('Tranche two pays only the difference', computeBenefit({...input, paidSoFar: 400000}).trancheAmount, 960000);
check('Tranche two has no balance when fully paid', computeBenefit({...input, paidSoFar: 1360000}).trancheAmount, 0);
check('Tranche two stays at zero if revised benefit falls', computeBenefit({...input, paidSoFar: 1400000}).trancheAmount, 0);
check('Annual cap', computeBenefit({...input, annualRemaining: 250000}).benefit, 250000);

const draft = computeBenefit({...input, lines: [lines[0], {...lines[1], confirmedBy: null}, lines[2]]});
check('Unconfirmed amounts reconcile invoice but earn no benefit', {
 coveredCost: draft.coveredCost, trancheAmount: draft.trancheAmount, blocked: draft.blocked,
 disputedCost: draft.disputedCost, patientShareSoFar: draft.patientShareSoFar,
}, {coveredCost: 500000, trancheAmount: 400000, blocked: false, disputedCost:1200000, patientShareSoFar:400000});
check('An unknown line amount prevents reconciliation even if known amounts match',
 computeBenefit({...input, lines: [...lines, {lineAmount: null, confirmedBy: null}]}).blocked, true);
const max = Number.MAX_SAFE_INTEGER;
check('Large VND values round down exactly', computeBenefit({
 lines: [{LineAmount: `${max}.00`, Category: 'COVERED', ConfirmedBy: 1}],
 invoiceTotal: max, coPayPercent: '20.01', perVisitLimit: max, annualRemaining: max,
}).benefit, Number(BigInt(max) * 7999n / 10000n));

check('Accent-insensitive uppercase description', classifyLine('THỰC PHẨM CHỨC NĂNG XYZ', ['thuc pham chuc nang']).suggestedCategory, 'EXCLUDED');
check('Accent-insensitive keyword and seeded reason', classifyLine('Dau goi ABC', [{Keyword: 'dầu gội', Reason: 'Dầu gội'}]),
 {suggestedCategory: 'EXCLUDED', reason: 'Dầu gội'});
check('Unaccented keyword with đ', classifyLine('Dịch vụ Đặc biệt', ['dac biet']).suggestedCategory, 'EXCLUDED');
check('Whole word match', classifyLine('Sửa chữa', ['sư']).suggestedCategory, 'COVERED');
check('Blank or unreadable', ['', '  ??  ', 'abc\uFFFD'].map(value => classifyLine(value, []).suggestedCategory),
 ['UNCERTAIN', 'UNCERTAIN', 'UNCERTAIN']);
async function checkSettlement() {
 // Replace the database module before importing settlement, so no database or local configuration is loaded.
 const dbPath = require.resolve('./db');
 const originalDb = require.cache[dbPath];
 const rowVersion = Buffer.alloc(8).toString('base64');
 const claim = {ClaimId: 1, WorkflowStatus: 'PAYMENT_SETTLEMENT', CurrentDataVersion: 1, RowVer: rowVersion};
 const saved = lines.map((line, index) => ({LineNo: index + 1, LineAmount: line.lineAmount,
  Category: line.category, ConfirmedBy: line.confirmedBy}));
 const config = {EvaluationId: 10, EvaluationCurrent: true, ApprovalEvaluationId: 10, Duplicate: false,
  InvoiceTotal: 2000000, CoPayPercent: 20, PerVisitLimit: 3000000, AnnualLimit: 20000000,
  AnnualUsed: 0, PaidOnClaimThisYear: 0, PaidSoFar: 0, TrancheOnePaid: 0, SuccessCount: 0};
 let scenario, paymentCalls;
 const run = async sql => {
  if (sql.includes('sp_getapplock')) return [];
  if (sql.includes('FROM ins.AppUser')) return [[{UserId: 1}], [claim]];
  if (sql.includes('FROM ins.ClaimEvent') && sql.includes('PaymentAttemptId FROM')) return [[], []];
  if (sql.includes('SELECT a.*,f.DocumentTypeCode')) return [saved, [], [], [], [],
   [{DetailsJson:JSON.stringify({sourceKey:require('node:crypto').createHash('sha256').update('[]').digest('hex'),paidEvaluationId:null})}]];
  if (sql.includes('ApprovalDetailsJson')) return [[{...config, ...scenario.config}], scenario.rules, []];
  if (sql.includes('usp_SaveSettlement')) return [[{SettlementId: 1}]];
  if (sql.includes('usp_ExecuteMockPayment')) {
   paymentCalls++;
   return [[{PaymentAttemptId: 1, StatusCode: 'SUCCEEDED'}]];
  }
  if (sql.includes('SELECT WorkflowStatus,RowVer')) return [[{...claim, WorkflowStatus: 'PAID'}]];
  if (sql.includes('INSERT ins.ClaimEvent')) return [];
  assert.fail('Unexpected settlement database call');
 };
 require.cache[dbPath] = {loaded: true, exports: {transaction: work => work(run),
  query: () => assert.fail('Unexpected call outside the mocked transaction')}};
 let getLines, payTranche;
 try {
  ({getLines, payTranche} = require('./settlement'));
 } finally {
  if (originalDb) require.cache[dbPath] = originalDb;
  else delete require.cache[dbPath];
 }
 const user = {id: 1, role: 'STAFF'};
 const payment = {requestId: require('node:crypto').randomUUID(), version: 1, rowVersion,
  trancheNo: 1, requestInfoForDisputed: false, note: 'Kiểm thử chi trả'};
 const warning = {RuleCode: 'R4_2', FailureRoute: 'MANUAL_REVIEW'};
 for (const {name, rule, acknowledgeWarnings, evaluationId = 10, duplicate = false, blockedBy} of [
  {name: 'UNKNOWN with current acknowledgment', rule: warning, acknowledgeWarnings: true},
  {name: 'UNKNOWN without acknowledgment', rule: warning, acknowledgeWarnings: false, blockedBy: 'R4_2'},
  {name: 'UNKNOWN with stale acknowledgment', rule: warning, acknowledgeWarnings: true, evaluationId: 9, blockedBy: 'R4_2'},
  {name: 'UNKNOWN on AUTO_REJECTED route with acknowledgment',
   rule: {RuleCode: 'R2_1', Outcome: 'UNKNOWN', FailureRoute: 'AUTO_REJECTED'}, acknowledgeWarnings: true},
  {name: 'UNKNOWN on AUTO_REJECTED route without acknowledgment',
   rule: {RuleCode: 'R2_1', Outcome: 'UNKNOWN', FailureRoute: 'AUTO_REJECTED'}, acknowledgeWarnings: false, blockedBy: 'R2_1'},
  {name: 'FAIL on a blocking route despite acknowledgment',
   rule: {RuleCode: 'R4_1', Outcome: 'FAIL', FailureRoute: 'AUTO_REJECTED'}, acknowledgeWarnings: true, blockedBy: 'R4_1'},
  {name: 'Paid duplicate despite acknowledgment', rule: warning, acknowledgeWarnings: true, duplicate: true, blockedBy: 'R4_1'},
 ]) {
  scenario = {rules: [rule], config: {Duplicate: duplicate,
   ApprovalDetailsJson: JSON.stringify({acknowledgeWarnings, evaluationId})}};
  paymentCalls = 0;
  const state = await getLines(user, 'CLM-TEST');
  check(`${name}: canPay`, state.canPay, !blockedBy);
  if (blockedBy) {
   const reason = new RegExp(`Rule ${blockedBy}\\b`);
   assert.match(state.benefit.reasons.join(' '), reason, name);
   await assert.rejects(payTranche(user, 'CLM-TEST', payment), {status: 409, message: reason}, name);
  } else {
   const result = await payTranche(user, 'CLM-TEST', payment);
   check(`${name}: paid amount`, result.amount, 1360000);
  }
  check(`${name}: payment calls`, paymentCalls, blockedBy ? 0 : 1);
  console.log(`PASS: ${name}`);
 }
}

console.log(`PASS: ${checks} benefit checks`);
checkSettlement().catch(error => { console.error(error); process.exitCode = 1; });
