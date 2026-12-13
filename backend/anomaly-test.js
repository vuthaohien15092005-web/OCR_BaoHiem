'use strict';
// Kiểm thử mô hình Isolation Forest: tất định, cô lập được hồ sơ khai khống, không chấm khi dữ liệu quá ít.
const { scorePortfolio, features } = require('./anomaly');
let pass = 0, total = 0;
const check = (ok, name) => { total++; if (ok) pass++; console.log((ok ? 'PASS ' : 'FAIL ') + name); };
const base = Array.from({ length: 200 }, (_, i) => ({ claimId: 'N' + i, memberId: 'M' + i, bankAccount: 'A' + i, hospital: 'BV ' + (i % 5),
  visitDate: new Date(Date.UTC(2026, 0, 1 + (i % 300))).toISOString().slice(0, 10), policyEffectiveDate: '2025-01-01', diseaseGroup: 'NORMAL', amount: 600000 + (i * 7919) % 900000 }));
const odd = { claimId: 'X1', memberId: 'MX', bankAccount: 'AX', hospital: 'BV 1', visitDate: '2026-09-15', policyEffectiveDate: '2025-01-01', diseaseGroup: 'NORMAL', amount: 25000000 };
const a = scorePortfolio([...base, odd]), b = scorePortfolio([...base, odd]);
check(a.get('X1').score === b.get('X1').score, 'cùng dữ liệu, cùng seed → cùng điểm (kiểm toán được)');
check(a.get('X1').anomalous, 'hồ sơ 25 triệu tại cơ sở có trung vị ~1 triệu bị đánh dấu bất thường');
check(a.get('X1').topFactors[0]?.key.startsWith('amount') || a.get('X1').topFactors[0]?.key === 'logAmount', 'giải thích nêu yếu tố số tiền');
const flagged = base.filter((c) => a.get(c.claimId).anomalous).length;
check(flagged / base.length < 0.03, `hồ sơ bình thường bị cảnh báo < 3% (thực tế ${flagged}/${base.length})`);
check(scorePortfolio(base.slice(0, 10)).get('N0').score === null, 'dưới 30 hồ sơ thì không chấm điểm');
const f = features(odd, base);
check(f.length === 5 && f.every(Number.isFinite), 'vector đặc trưng đủ 5 chiều, là số hữu hạn');
console.log(`PASS: ${pass}/${total} kiểm thử mô hình bất thường`);
process.exitCode = pass === total ? 0 : 1;
