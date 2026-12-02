'use strict';

const categories = new Set(['COVERED', 'EXCLUDED', 'UNCERTAIN']);

function words(value) {
 return value.normalize('NFD').toLowerCase().replace(/\p{M}/gu, '').replace(/đ/g, 'd')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function classifyLine(description, keywords = []) {
 if (typeof description !== 'string' || !/\p{L}/u.test(description) || description.includes('\uFFFD')) {
  return {suggestedCategory: 'UNCERTAIN', reason: 'Mô tả trống hoặc không đọc được.'};
 }
 const descriptionWords = ` ${words(description)} `;
 for (const entry of keywords) {
  const keyword = typeof entry === 'string' ? entry : entry.keyword ?? entry.Keyword;
  const normalized = words(keyword);
  if (normalized && descriptionWords.includes(` ${normalized} `)) {
   const reason = typeof entry === 'string' ? null : entry.reason ?? entry.Reason;
   return {suggestedCategory: 'EXCLUDED', reason: reason || `Từ khóa loại trừ: ${keyword}`};
  }
 }
 return {suggestedCategory: 'COVERED', reason: 'Mô tả đọc được và không khớp từ khóa loại trừ.'};
}

function wholeVnd(value, name) {
 if (typeof value === 'string' && /^\d+(?:\.0+)?$/.test(value)) value = BigInt(value.split('.')[0]);
 if (typeof value === 'number' && Number.isSafeInteger(value)) value = BigInt(value);
 if (typeof value !== 'bigint' || value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) {
  throw new RangeError(`${name} phải là số nguyên VND không âm trong miền số nguyên an toàn.`);
 }
 return value;
}

function coPayBasisPoints(value) {
 const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value));
 if (!match || Number(value) > 100) throw new RangeError('coPayPercent phải từ 0 đến 100, tối đa hai chữ số thập phân.');
 return BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0'));
}

// AnnualRemaining is the cap available for this calculation before subtracting paidSoFar.
// When the balance already excludes earlier payments on this claim, add them back first.
function computeBenefit({lines, invoiceTotal, coPayPercent, perVisitLimit, annualRemaining, paidSoFar = 0, claimLevelPass = true}) {
 const invoice = wholeVnd(invoiceTotal, 'invoiceTotal');
 const visitLimit = wholeVnd(perVisitLimit, 'perVisitLimit');
 const annual = wholeVnd(annualRemaining, 'annualRemaining');
 const paid = wholeVnd(paidSoFar, 'paidSoFar');
 const coPay = coPayBasisPoints(coPayPercent);
 const costs = {COVERED: 0n, EXCLUDED: 0n, UNCERTAIN: 0n};
 let lineTotal = 0n;
 let missingAmount = false;
 for (const line of lines) {
  const value = line.lineAmount ?? line.LineAmount;
  if (value == null) {
   missingAmount = true;
   continue;
  }
  const amount = wholeVnd(value, 'lineAmount');
  lineTotal += amount;
  const category = (line.confirmedBy ?? line.ConfirmedBy) == null ? 'UNCERTAIN' : line.category ?? line.Category;
  if (!categories.has(category)) throw new RangeError('Dòng đã xác nhận phải có Category hợp lệ.');
  costs[category] += amount;
 }

 const reasons = [];
 if (claimLevelPass === false) reasons.push('Quy tắc cấp hồ sơ chưa đạt.');
 if (missingAmount) reasons.push('Có dòng chưa xác định được thành tiền.');
 const difference = lineTotal - invoice;
 const rounding = !missingAmount && difference !== 0n && difference >= -1000n && difference <= 1000n && invoice % 1000n === 0n;
 if (difference !== 0n && !rounding) reasons.push('Tổng thành tiền các dòng không khớp tổng hóa đơn.');
 const reconciled = !missingAmount && (difference === 0n || rounding);
 const basis = lineTotal < invoice ? lineTotal : invoice;
 const coveredOnInvoice = basis - costs.EXCLUDED - costs.UNCERTAIN;
 const coveredBasis = coveredOnInvoice > 0n ? coveredOnInvoice : 0n;

 const afterCoPay = coveredBasis * (10000n - coPay) / 10000n;
 const benefit = reconciled ? [afterCoPay, visitLimit, annual].reduce((min, amount) => amount < min ? amount : min) : 0n;
 const disputed = reconciled ? costs.UNCERTAIN : invoice;
 const patientShare = invoice - benefit - disputed;
 const blocked = reasons.length > 0;
 return {
  coveredCost: Number(wholeVnd(costs.COVERED, 'coveredCost')),
  excludedCost: Number(wholeVnd(costs.EXCLUDED, 'excludedCost')),
  disputedCost: Number(wholeVnd(disputed, 'disputedCost')),
  benefit: Number(benefit),
  trancheAmount: !blocked && benefit > paid ? Number(benefit - paid) : 0,
  patientShareSoFar: Number(patientShare > 0n ? patientShare : 0n),
  blocked,
  reasons,
  calculationBase: reconciled ? Number(basis) : null,
  flags: rounding ? ['ROUNDING'] : [],
 };
}

module.exports = {classifyLine, computeBenefit};
