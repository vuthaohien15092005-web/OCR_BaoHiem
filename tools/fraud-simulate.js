'use strict';
// Mô phỏng một danh mục 12 tháng để đo tín hiệu trục lợi: số tình huống gài sẵn được phát hiện và tỷ lệ hồ sơ bình thường bị cảnh báo nhầm.
const { detectSignals } = require('../backend/fraud-signals');
const { scorePortfolio } = require('../backend/anomaly');
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const R = rng(20261212);
const pick = (a) => a[Math.floor(R() * a.length)];
const gauss = () => Math.sqrt(-2 * Math.log(R() || 1e-9)) * Math.cos(2 * Math.PI * R());
const amt = () => Math.round(900000 * Math.exp(0.6 * gauss()) / 1000) * 1000;
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => iso(new Date(new Date(s + 'T00:00:00Z').getTime() + n * 86400000));
const START = '2026-01-01';
// 20 cơ sở y tế, quy mô khác nhau (một vài bệnh viện lớn)
const hospitals = Array.from({ length: 20 }, (_, i) => ({ name: 'BV ' + String(i + 1).padStart(2, '0'), w: 1 / (i + 1) ** 0.9 }));
const wsum = hospitals.reduce((a, h) => a + h.w, 0);
const pickHosp = () => { let x = R() * wsum; for (const h of hospitals) { x -= h.w; if (x <= 0) return h.name; } return hospitals[0].name; };
// 2.000 người được bảo hiểm, ngày hiệu lực trải trong 2 năm trước đó
const members = Array.from({ length: 2000 }, (_, i) => ({ id: 'M' + i, acc: 'ACC' + i, eff: addDays('2024-06-01', Math.floor(R() * 760)) }));
const claims = [];
let id = 0;
for (let k = 0; k < 1500; k++) {
  const m = pick(members);
  let visit = addDays(START, Math.floor(R() * 365));
  if (visit < m.eff) continue;
  // gia đình: ~8% hồ sơ nhận tiền qua tài khoản người thân (cùng tài khoản cho 2 người)
  const acc = R() < 0.08 ? 'ACC' + (Number(m.id.slice(1)) ^ 1) : m.acc;
  claims.push({ claimId: 'C' + id++, memberId: m.id, bankAccount: acc, hospital: pickHosp(), visitDate: visit, policyEffectiveDate: m.eff, diseaseGroup: R() < 0.1 ? 'SPECIAL' : 'NORMAL', planted: null, amount: amt() });
}
const normalN = claims.length;
// Gài 4 kiểu trục lợi
// S1: một tài khoản nhận tiền cho 5 người khác nhau
for (let i = 0; i < 5; i++) { const m = members[1500 + i]; claims.push({ claimId: 'C' + id++, memberId: m.id, bankAccount: 'ACC-RING', hospital: pickHosp(), visitDate: addDays('2026-05-01', i * 9), policyEffectiveDate: m.eff, diseaseGroup: 'NORMAL', planted: 'S1' , amount: amt() }); }
// S2: cơ sở y tế "ma" phát sinh 12 hồ sơ trong 3 tuần
for (let i = 0; i < 12; i++) { const m = members[1600 + i]; claims.push({ claimId: 'C' + id++, memberId: m.id, bankAccount: m.acc, hospital: 'PK Tư nhân X', visitDate: addDays('2026-08-03', Math.floor(i * 1.7)), policyEffectiveDate: m.eff, diseaseGroup: 'NORMAL', planted: 'S2' , amount: amt() }); }
// S3: 6 hồ sơ phát sinh 1–5 ngày sau khi hết thời gian chờ
for (let i = 0; i < 6; i++) { const m = members[1700 + i]; const eff = addDays('2026-03-01', i * 20); claims.push({ claimId: 'C' + id++, memberId: m.id, bankAccount: m.acc, hospital: pickHosp(), visitDate: addDays(eff, 31 + (i % 5)), policyEffectiveDate: eff, diseaseGroup: 'NORMAL', planted: 'S3' , amount: amt() }); }
// S4: một người nộp 4 hồ sơ trong 25 ngày
{ const m = members[1800]; for (let i = 0; i < 4; i++) claims.push({ claimId: 'C' + id++, memberId: m.id, bankAccount: m.acc, hospital: pickHosp(), visitDate: addDays('2026-10-02', i * 8), policyEffectiveDate: m.eff, diseaseGroup: 'NORMAL', planted: 'S4' , amount: amt() }); }
// S5: khai khống số tiền (upcoding) tại cơ sở bình thường, đúng hạn, tài khoản riêng: các luật F1–F4 không bắt được
for (let i = 0; i < 5; i++) { const m = members[1900 + i]; claims.push({ claimId: 'C' + id++, memberId: m.id, bankAccount: m.acc, hospital: pickHosp(), visitDate: addDays('2026-06-10', i * 23), policyEffectiveDate: m.eff, diseaseGroup: 'NORMAL', planted: 'S5', amount: 15000000 + i * 2000000 }); }
claims.sort((a, b) => a.visitDate.localeCompare(b.visitDate) || a.claimId.localeCompare(b.claimId));
const res = { normal: { n: 0, flagged: 0, byCode: {}, ml: 0, either: 0 }, schemes: {} };
const ml = scorePortfolio(claims);
const t0 = Date.now();
claims.forEach((c, i) => {
  const s = detectSignals(c, claims.slice(0, i));
  if (c.planted) {
    const r = res.schemes[c.planted] ||= { claims: 0, flagged: 0, codes: {} };
    const a = ml.get(c.claimId).anomalous; r.ml = (r.ml || 0) + (a ? 1 : 0); r.either = (r.either || 0) + (a || s.length ? 1 : 0);
    r.claims++; if (s.length) r.flagged++; s.forEach((x) => r.codes[x.code] = (r.codes[x.code] || 0) + 1);
  } else {
    const a = ml.get(c.claimId).anomalous; if (a) res.normal.ml++; if (a || s.length) res.normal.either++;
    res.normal.n++; if (s.length) res.normal.flagged++; s.forEach((x) => res.normal.byCode[x.code] = (res.normal.byCode[x.code] || 0) + 1);
  }
});
res.ms = Date.now() - t0; res.total = claims.length;
console.log(JSON.stringify(res, null, 1));
require('fs').writeFileSync(require('path').join(__dirname,'fraud-simulate-result.json'), JSON.stringify(res, null, 1));
