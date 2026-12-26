// でたらめな定義と操作で、NaN や範囲の外の値が出ないか（ENG-07・TST-02）。収支も確かめる（PHY-07）。引数は乱数の種と件数
import { STANDARD as S, compile, initial, tick, reactivity } from './model.mjs';
let seed = +(process.argv[2] ?? 1); const N = +(process.argv[3] ?? 500), R = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }, pick = (a) => a[Math.floor(R() * a.length)];
const f = () => (R() < 0.5 ? pick([0.8, 1.2]) : 0.8 + 0.4 * R()); // 半分は端の値
const o = { 計算できない: 0, 有限でない: 0, 沸く圧力を下回る: 0, 収支の違反: 0 }, ends = {}, m = { 残りJ: 0, 残りの比: 0, 反応度pcm: 0, 核分裂: 0, '1刻みの圧力': 0, n: 9, c: 9 }; let sections = 0, both = 0;
for (let run = 0; run < N; run++) {
  const d = { ...S, controls: { ...S.controls, auto: R() < 0.5 }, start: pick([0.1, 0.5, 1]), doppler: pick([0, -2.5e-5, -5e-5]), moderator: pick([0, -2e-4, -4e-4]), decay: pick([0, 1]) };
  d.cf *= f(); d.cm *= f(); d.cs *= f(); d.tf = 308 + 342 * f(); d.ts = 308 - 33 * f(); d.expansion *= f(); d.relief *= f(); d.spray *= f(); d.coast *= f(); d.dumpSlope *= f();
  const e = compile(d), s = initial(e); let end = '続く';
  for (let k = 0; k < 20 && end === '続く'; k++) {
    const c = s.controls; for (let j = 0; j < 2; j++) switch (Math.floor(R() * 6)) { case 0: c.rod = pick([0, 0.1, 0.2, 0.5, 1, R()]); break; case 1: c.pump = R() < 0.6; break; case 2: c.speed = pick([0.5, 1, 1.1]); break; case 3: c.load = pick([0, 0.1, 1, 1.1, R()]); break; case 4: if (s.drop < 0 && R() < 0.1) s.drop = 0; break; case 5: c.auto = R() < 0.5; }
    const sum = { fission: 0, decay: 0, turbine: 0, dump: 0 }, b = { tf: s.tf, tm: s.tm, ts: s.ts };
    for (let i = 0, n = pick([20, 200, 2000, 12000, 120000]); i < n; i++) {
      const p0 = s.p, ev = tick(e, s, sum); if (ev === null) { o.計算できない++; end = '計算できない'; break; }
      m['1刻みの圧力'] = Math.max(m['1刻みの圧力'], Math.abs(s.p - p0)); if (s.p < s.pl) o.沸く圧力を下回る++;
      m.核分裂 = Math.max(m.核分裂, s.n); m.n = Math.min(m.n, s.n); for (const x of s.c) m.c = Math.min(m.c, x);
      if (i % 20 === 0) { const q = reactivity(e, s.rod, s.drop, s.tf, s.tm); m.反応度pcm = Math.max(m.反応度pcm, (q.rods + q.doppler + q.moderator) * 1e5); }
      if (ev.includes('scram') && ev.some((x) => x.startsWith('relief'))) both++;
      const l = ev.find((x) => x.startsWith('limit')); if (l) { end = l; break; }
    }
    const inn = sum.fission + sum.decay, left = Math.abs(inn - sum.turbine - sum.dump - e.cf * (s.tf - b.tf) - e.cm * (s.tm - b.tm) - e.cs * (s.ts - b.ts)) * 1e6;
    if (left > Math.max(inn, 100)) o.収支の違反++; m.残りJ = Math.max(m.残りJ, left); m.残りの比 = Math.max(m.残りの比, left / 1e6 / Math.max(inn, 1e-4)); sections++;
    for (const q of ['tf', 'tm', 'ts', 'p', 'w', 'n', 'pl']) if (!Number.isFinite(s[q])) o.有限でない++;
  }
  ends[end] = (ends[end] ?? 0) + 1;
}
console.log(JSON.stringify({ 種: process.argv[2] ?? 1, 件: N, 区間: sections, ...o, 弁とスクラムが同じ刻み: both, 最大最小: m, 終わり: ends }));
