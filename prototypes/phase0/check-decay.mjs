// 崩壊熱の群を、ANS-5.1（1973）の曲線の表に合わせる（Garland, "Decay Heat Estimates for MNR", 1999 の付録 2 の表）
const TABLE = [[0.1, 0.0675], [1, 0.0625], [2, 0.059], [4, 0.0552], [6, 0.0533], [8, 0.0512], [10, 0.05], [20, 0.045], [40, 0.0396], [60, 0.0365], [80, 0.0346], [100, 0.0331], [200, 0.0275], [400, 0.0235], [600, 0.0211], [800, 0.0196], [1e3, 0.0185], [2e3, 0.0157], [4e3, 0.0128], [6e3, 0.0112], [8e3, 0.0105], [1e4, 0.00965], [2e4, 0.00795], [4e4, 0.00625], [6e4, 0.00566], [8e4, 0.00505], [1e5, 0.00475], [2e5, 0.004], [4e5, 0.00339], [6e5, 0.0031], [8e5, 0.00282], [1e6, 0.00267]];
const tau = [2, 15, 100, 600, 3000, 15000, 80000, 600000, 1e8];
const x = tau.map(() => 0.006);
for (let it = 0; it < 30000; it++) for (let j = 0; j < x.length; j++) {
  let a = 0, b = 0;
  for (const [t, F] of TABLE) { let m = 0; for (let k = 0; k < x.length; k++) m += x[k] * Math.exp(-t / tau[k]); const g = Math.exp(-t / tau[j]) / F; a += ((F - m) / F) * g; b += g * g; }
  x[j] = Math.max(0, x[j] + a / b);
}
const r = x.map((v) => +v.toPrecision(3)), f = (t) => r.reduce((p, q, k) => p + q * Math.exp(-t / tau[k]), 0);
console.log(JSON.stringify(tau.map((t, i) => [t, r[i]])), '合計', f(0).toFixed(5));
let w = [0, 0]; for (const [t, F] of TABLE) { const d = f(t) / F - 1; if (Math.abs(d) > Math.abs(w[0])) w = [d, t]; }
console.log('表とのずれの最大', (w[0] * 100).toFixed(2) + '%', w[1], '秒');
for (const t of [0.1, 1, 10, 60, 600, 3600, 86400]) console.log(t, '秒', (f(t) * 100).toFixed(3) + '%');
