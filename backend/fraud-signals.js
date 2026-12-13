'use strict';
// Cảnh báo dấu hiệu trục lợi giữa nhiều hồ sơ (OCR_BaoHiem).
// Mỗi tín hiệu chỉ đưa hồ sơ sang thẩm định kèm lý do, không tự kết luận gian lận.

const DAY = 86400000;
const toDate = (v) => (v instanceof Date ? v : new Date(v + 'T00:00:00Z'));
const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / DAY);

const DEFAULTS = {
  sharedAccountWindowDays: 365, sharedAccountMinPersons: 3,
  hospitalWindowDays: 30, hospitalMinClaims: 6, hospitalRatio: 3,
  postWaitingDays: 7, waitingNormalDays: 30, waitingSpecialDays: 365,
  frequentWindowDays: 30, frequentMinClaims: 3,
};

/**
 * @param {object} claim   hồ sơ đang xét: {claimId, memberId, bankAccount, hospital, visitDate, policyEffectiveDate, diseaseGroup}
 * @param {object[]} history các hồ sơ khác đã nộp (cùng cấu trúc), không gồm hồ sơ đang xét
 * @returns {{code:string, reason:string, evidence:object}[]}
 */
function detectSignals(claim, history, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const out = [];
  const before = (c, w) => { const d = daysBetween(c.visitDate, claim.visitDate); return d >= 0 && d <= w; };

  // F1. Một tài khoản nhận tiền cho nhiều người được bảo hiểm
  if (claim.bankAccount) {
    const persons = new Set([claim.memberId]);
    for (const c of history) if (c.bankAccount === claim.bankAccount && before(c, o.sharedAccountWindowDays)) persons.add(c.memberId);
    if (persons.size >= o.sharedAccountMinPersons)
      out.push({ code: 'F1_SHARED_ACCOUNT', reason: `Tài khoản thụ hưởng nhận tiền cho ${persons.size} người được bảo hiểm trong ${o.sharedAccountWindowDays} ngày`, evidence: { persons: [...persons] } });
  }

  // F2. Cơ sở y tế có số hồ sơ tăng đột biến so với chính lịch sử của cơ sở đó
  {
    const sameHosp = history.filter((c) => c.hospital === claim.hospital);
    const recent = sameHosp.filter((c) => before(c, o.hospitalWindowDays)).length + 1;
    const base = sameHosp.filter((c) => { const d = daysBetween(c.visitDate, claim.visitDate); return d > o.hospitalWindowDays && d <= o.hospitalWindowDays * 4; }).length / 3;
    const span = history.length ? Math.max(...history.map((c) => daysBetween(c.visitDate, claim.visitDate))) : 0;
    const enoughHistory = span >= o.hospitalWindowDays * 4;
    const spike = enoughHistory && recent >= Math.max(o.hospitalMinClaims, o.hospitalRatio * base);
    if (spike)
      out.push({ code: 'F2_HOSPITAL_SPIKE', reason: base > 0
        ? `Cơ sở "${claim.hospital}" có ${recent} hồ sơ trong ${o.hospitalWindowDays} ngày, gấp ${(recent / base).toFixed(1)} lần mức bình quân 90 ngày trước đó`
        : `Cơ sở "${claim.hospital}" chưa từng phát sinh hồ sơ nhưng có ${recent} hồ sơ trong ${o.hospitalWindowDays} ngày`, evidence: { recent, baseline: base } });
  }

  // F3. Điều trị ngay sau khi hết thời gian chờ
  if (claim.policyEffectiveDate) {
    const wait = claim.diseaseGroup === 'SPECIAL' ? o.waitingSpecialDays : o.waitingNormalDays;
    const after = daysBetween(claim.policyEffectiveDate, claim.visitDate) - wait;
    if (after >= 0 && after <= o.postWaitingDays)
      out.push({ code: 'F3_RIGHT_AFTER_WAITING', reason: `Ngày điều trị chỉ ${after} ngày sau khi hết thời gian chờ ${wait} ngày`, evidence: { daysAfter: after } });
  }

  // F4. Nhiều hồ sơ liên tiếp của cùng một người
  const same = history.filter((c) => c.memberId === claim.memberId && before(c, o.frequentWindowDays)).length + 1;
  if (same >= o.frequentMinClaims)
    out.push({ code: 'F4_FREQUENT_CLAIMS', reason: `Người được bảo hiểm có ${same} hồ sơ trong ${o.frequentWindowDays} ngày`, evidence: { count: same } });

  // F5. Chữ in trên hóa đơn khác dữ liệu trong mã QR của chính hóa đơn đó
  if (claim.qrMismatches && claim.qrMismatches.length)
    out.push({ code: 'F5_QR_MISMATCH', reason: 'Chữ in trên hóa đơn khác mã QR: ' + claim.qrMismatches.map((m) => { const f = (v) => (m.code === 'TOTAL_AMOUNT' ? new Intl.NumberFormat('vi-VN').format(Number(v)) + ' ₫' : v); return `${m.label} in ${f(m.printed)}, trong mã QR ${f(m.qr)}`; }).join('; '), evidence: { fields: claim.qrMismatches } });

  return out;
}

module.exports = { detectSignals, DEFAULTS };
