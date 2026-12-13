'use strict';
const assert = require('assert');
const { detectSignals } = require('./fraud-signals');
const base = { claimId: 'X', memberId: 'M1', bankAccount: 'ACC1', hospital: 'BV A', visitDate: '2026-10-15', policyEffectiveDate: '2026-01-01', diseaseGroup: 'NORMAL' };
const codes = (c, h) => detectSignals(c, h).map((s) => s.code).sort();
let n = 0; const t = (name, fn) => { fn(); n++; console.log('PASS', name); };
t('hồ sơ bình thường không có cảnh báo', () => assert.deepStrictEqual(codes(base, []), []));
t('F1: tài khoản dùng cho 3 người', () => assert.deepStrictEqual(codes(base, [{ ...base, memberId: 'M2', visitDate: '2026-08-01' }, { ...base, memberId: 'M3', visitDate: '2026-09-01' }]), ['F1_SHARED_ACCOUNT']));
t('F1: 2 người chưa đủ ngưỡng', () => assert.deepStrictEqual(codes(base, [{ ...base, memberId: 'M2', visitDate: '2026-08-01' }]), []));
t('F1: hồ sơ cũ hơn 365 ngày không tính', () => assert.deepStrictEqual(codes(base, [{ ...base, memberId: 'M2', visitDate: '2025-01-01' }, { ...base, memberId: 'M3', visitDate: '2025-02-01' }]), []));
t('F2: cơ sở y tế tăng đột biến so với lịch sử của chính nó', () => {
  const h = [];
  for (let i = 0; i < 3; i++) h.push({ ...base, memberId: 'Q' + i, bankAccount: 'Q' + i, visitDate: '2026-0' + (5 + i) + '-20' });
  for (let i = 0; i < 7; i++) h.push({ ...base, memberId: 'P' + i, bankAccount: 'B' + i, visitDate: '2026-10-0' + (i + 1) });
  assert.deepStrictEqual(codes(base, h), ['F2_HOSPITAL_SPIKE']);
});
t('F2: cơ sở lớn nhưng ổn định thì không cảnh báo', () => {
  const h = [];
  for (let d = 0; d < 120; d += 4) h.push({ ...base, memberId: 'R' + d, bankAccount: 'R' + d, visitDate: new Date(Date.UTC(2026, 9, 14) - d * 86400000).toISOString().slice(0, 10) });
  assert.deepStrictEqual(codes(base, h), []);
});
t('F3: điều trị 3 ngày sau khi hết thời gian chờ', () => assert.deepStrictEqual(codes({ ...base, policyEffectiveDate: '2026-09-12' }, []), ['F3_RIGHT_AFTER_WAITING']));
t('F3: còn trong thời gian chờ thì không cảnh báo (đã có quy tắc R2_1)', () => assert.deepStrictEqual(codes({ ...base, policyEffectiveDate: '2026-10-01' }, []), []));
t('F3: bệnh đặc biệt dùng mốc 365 ngày', () => assert.deepStrictEqual(codes({ ...base, policyEffectiveDate: '2025-10-12', diseaseGroup: 'SPECIAL' }, []), ['F3_RIGHT_AFTER_WAITING']));
t('F4: 3 hồ sơ trong 30 ngày', () => assert.deepStrictEqual(codes(base, [{ ...base, visitDate: '2026-09-25' }, { ...base, visitDate: '2026-10-05' }]), ['F4_FREQUENT_CLAIMS']));
t('lý do luôn có nội dung', () => detectSignals({ ...base, policyEffectiveDate: '2026-09-12' }, []).forEach((s) => assert.ok(s.reason.length > 10)));
t('F5: chữ in khác mã QR', () => assert.deepStrictEqual(codes({ ...base, qrMismatches: [{ code: 'TOTAL_AMOUNT', label: 'Tổng tiền', printed: '2500000', qr: '2100000' }] }, []), ['F5_QR_MISMATCH']));
console.log(`PASS: ${n}/12 kiểm thử cảnh báo trục lợi`);
