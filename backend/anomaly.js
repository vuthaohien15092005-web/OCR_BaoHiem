'use strict';
// Học máy không giám sát (Isolation Forest) chấm điểm bất thường cho hồ sơ bồi thường.
// Không cần nhãn gian lận: mô hình học "hồ sơ bình thường trông thế nào" từ chính danh mục,
// hồ sơ càng dễ bị cô lập (ít lần chia cây) thì điểm càng cao. Điểm chỉ dùng để xếp hàng ưu tiên
// thẩm định, không tự từ chối hồ sơ.

const DAY = 86400000;
const toDate = (v) => (v instanceof Date ? v : new Date(String(v).slice(0, 10) + 'T00:00:00Z'));
const days = (a, b) => Math.round((toDate(b) - toDate(a)) / DAY);

const FEATURES = [
  ['logAmount', 'Số tiền yêu cầu (log)'],
  ['accountPersons', 'Số người dùng chung tài khoản nhận tiền (365 ngày)'],
  ['hospitalSurge', 'Mức tăng hồ sơ của cơ sở y tế (30 ngày / bình quân)'],
  ['amountVsHospital', 'Số tiền so với trung vị của cùng cơ sở y tế (log)'],
  ['memberClaims30', 'Số hồ sơ của người được bảo hiểm trong 30 ngày'],
];

/** Đặc trưng của một hồ sơ, chỉ dùng các hồ sơ nộp trước nó (không nhìn trước tương lai). */
// Số tiền chưa xác định (khách không nhập, OCR chưa đọc được tổng tiền hóa đơn) thì không phải là "0 đồng":
// gán bằng trung vị của danh mục để đặc trưng số tiền trung tính, và không dùng số tiền để giải thích.
const known = (v) => Number(v) > 0;
function features(claim, history, fallbackAmount = 1000000) {
  const prior = history.filter((c) => c.claimId !== claim.claimId && days(c.visitDate, claim.visitDate) >= 0);
  const within = (c, w) => days(c.visitDate, claim.visitDate) <= w;
  const persons = new Set([claim.memberId]);
  if (claim.bankAccount) for (const c of prior) if (c.bankAccount === claim.bankAccount && within(c, 365)) persons.add(c.memberId);
  const hosp = prior.filter((c) => c.hospital === claim.hospital);
  const recent = hosp.filter((c) => within(c, 30)).length + 1;
  const base = hosp.filter((c) => { const d = days(c.visitDate, claim.visitDate); return d > 30 && d <= 120; }).length / 3;
  const amounts = hosp.map((c) => Number(c.amount) || 0).filter((v) => v > 0).sort((a, b) => a - b);
  const hospMedian = amounts.length >= 5 ? amounts[Math.floor(amounts.length / 2)] : null;
  const hasAmount = known(claim.amount);
  const amount = hasAmount ? Number(claim.amount) : fallbackAmount;
  return [
    Math.log10(amount),
    persons.size,
    recent / (base + 1),
    hasAmount && hospMedian ? Math.log10(amount / hospMedian) : 0,
    prior.filter((c) => c.memberId === claim.memberId && within(c, 30)).length + 1,
  ];
}

function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const H = (n) => Math.log(n) + 0.5772156649;
const c = (n) => (n <= 1 ? 0 : 2 * H(n - 1) - (2 * (n - 1)) / n);

function buildTree(rows, depth, limit, R) {
  if (depth >= limit || rows.length <= 1) return { size: rows.length };
  const dims = rows[0].length, candidates = [];
  for (let d = 0; d < dims; d++) {
    let lo = Infinity, hi = -Infinity;
    for (const r of rows) { if (r[d] < lo) lo = r[d]; if (r[d] > hi) hi = r[d]; }
    if (hi > lo) candidates.push([d, lo, hi]);
  }
  if (!candidates.length) return { size: rows.length };
  const [dim, lo, hi] = candidates[Math.floor(R() * candidates.length)];
  const split = lo + R() * (hi - lo);
  const left = [], right = [];
  for (const r of rows) (r[dim] < split ? left : right).push(r);
  return { dim, split, left: buildTree(left, depth + 1, limit, R), right: buildTree(right, depth + 1, limit, R) };
}
function pathLength(x, node, depth) {
  if (!node.left) return depth + c(node.size);
  return pathLength(x, x[node.dim] < node.split ? node.left : node.right, depth + 1);
}

/** Huấn luyện Isolation Forest (Liu, Ting & Zhou, 2008). Cùng seed → cùng kết quả, kiểm toán được. */
function train(rows, { trees = 150, sample = 256, seed = 20261213 } = {}) {
  const R = rng(seed), n = Math.min(sample, rows.length), limit = Math.ceil(Math.log2(Math.max(2, n)));
  const forest = [];
  for (let t = 0; t < trees; t++) {
    const pickRows = [];
    for (let i = 0; i < n; i++) pickRows.push(rows[Math.floor(R() * rows.length)]);
    forest.push(buildTree(pickRows, 0, limit, R));
  }
  return { forest, n };
}
function score(model, x) {
  const mean = model.forest.reduce((s, t) => s + pathLength(x, t, 0), 0) / model.forest.length;
  return 2 ** (-mean / c(model.n));
}

const vnd = (v) => new Intl.NumberFormat('vi-VN').format(Math.round(v / 1000) * 1000) + ' ₫';
function describe(key, v, med) {
  switch (key) {
    case 'logAmount': return `Tổng tiền hóa đơn ${vnd(10 ** v)}, trung vị danh mục ${vnd(10 ** med)}`;
    case 'amountVsHospital': return `Số tiền gấp ${(10 ** v).toFixed(1)} lần trung vị của cùng cơ sở y tế`;
    case 'accountPersons': return `${v} người dùng chung tài khoản nhận tiền (thông thường ${med})`;
    case 'hospitalSurge': return `Cơ sở y tế có số hồ sơ 30 ngày gấp ${v.toFixed(1)} lần bình quân (thông thường ${med.toFixed(1)})`;
    default: return `${v} hồ sơ của cùng người trong 30 ngày (thông thường ${med})`;
  }
}

/** Giải thích: đặc trưng nào lệch xa trung vị danh mục nhất (đo bằng số lần độ lệch tuyệt đối trung vị). */
function explain(rows, x, hasAmount = true) {
  return FEATURES.map(([key, label], d) => {
    const col = rows.map((r) => r[d]).sort((a, b) => a - b);
    const med = col[Math.floor(col.length / 2)];
    const dev = col.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
    // MAD = 0 khi hơn nửa danh mục cùng một giá trị (ví dụ 1 người / 1 tài khoản): dùng độ lệch trung bình thay thế.
    const mad = dev[Math.floor(col.length / 2)] || dev.reduce((s, v) => s + v, 0) / dev.length || 1;
    return { key, label, text: describe(key, x[d], med), value: Math.round(x[d] * 100) / 100, median: Math.round(med * 100) / 100, deviation: Math.round((Math.abs(x[d] - med) / mad) * 10) / 10 };
  }).filter((f) => hasAmount || !f.key.toLowerCase().includes('amount')).sort((a, b) => b.deviation - a.deviation).slice(0, 2);
}

/**
 * Chấm điểm toàn danh mục. Ngưỡng mặc định 0.65, chọn trên danh mục mô phỏng để cảnh báo nhầm dưới 1%.
 * @returns Map claimId -> {score, anomalous, topFactors}
 */
function scorePortfolio(claims, { threshold = 0.65, ...opts } = {}) {
  const amounts = claims.map((cl) => Number(cl.amount)).filter((v) => v > 0).sort((a, b) => a - b);
  const fallback = amounts.length ? amounts[Math.floor(amounts.length / 2)] : 1000000;
  const rows = claims.map((cl) => features(cl, claims, fallback));
  const out = new Map();
  if (rows.length < 30) { claims.forEach((cl) => out.set(cl.claimId, { score: null, anomalous: false, topFactors: [], note: 'Cần tối thiểu 30 hồ sơ để huấn luyện' })); return out; }
  const model = train(rows, opts);
  claims.forEach((cl, i) => {
    const s = score(model, rows[i]);
    out.set(cl.claimId, { score: Math.round(s * 1000) / 1000, anomalous: s >= threshold, topFactors: s >= threshold ? explain(rows, rows[i], known(cl.amount)) : [] });
  });
  return out;
}

module.exports = { FEATURES, features, train, score, scorePortfolio };
