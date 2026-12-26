// 始めの釣り合い（DEF-04）と、操作の範囲の端どうしの組み合わせ（TST-02）
// 引数: 始め 出力（0.1〜1）… 12 個の値の 4,096 通りで始め、何もせずに 10 秒。係数を ±20% にした組と、範囲の両端（0 と −5、0 と −40）にした組
//       操作 … 5 つの操作の上下限 32 通り × 始めの出力 × 係数。10 分
import { STANDARD as S, compile, initial, tick, apply, margin, reactivity } from './model.mjs';
const [mode, a] = process.argv.slice(2), K = ['cf', 'cm', 'cs', 'expansion', 'relief', 'spray', 'coast', 'dumpSlope'];
if (mode === '始め') for (const [label, D, M] of [['係数 ±20%', [-2e-5, -3e-5], [-1.6e-4, -2.4e-4]], ['係数は範囲の両端', [0, -5e-5], [0, -4e-4]]]) {
  const o = { ずれ: 0, できごと: 0, 余裕の最小: 99, '2次側の最高': 0, 水の最小: 99, 蒸気の最小: 99 };
  for (let b = 0; b < 4096; b++) {
    const bit = (i) => (b >> i) & 1, d = { ...S, start: +a, doppler: D[bit(8)], moderator: M[bit(9)], tf: 308 + 342 * (bit(10) ? 1.2 : 0.8), ts: 308 - 33 * (bit(11) ? 1.2 : 0.8) }; K.forEach((k, i) => { d[k] *= bit(i) ? 1.2 : 0.8; });
    const e = compile(d), s = initial(e), z = { ...s }, x = e.expansion * (s.tm - e.tm); o.余裕の最小 = Math.min(o.余裕の最小, margin(e, s)); o['2次側の最高'] = Math.max(o['2次側の最高'], s.ts); o.水の最小 = Math.min(o.水の最小, e.waterVolume + x); o.蒸気の最小 = Math.min(o.蒸気の最小, e.steamVolume - x);
    for (let i = 0; i < 2000; i++) o.できごと += tick(e, s).length; for (const k of ['n', 'tf', 'tm', 'ts', 'w', 'p']) o.ずれ = Math.max(o.ずれ, Math.abs(s[k] / z[k] - 1));
  }
  console.log(`始め ${a}・${label}:`, JSON.stringify(o));
} else {
  const ends = {}; let count = 0, bad = 0, over = 0, top = 0;
  for (const start of [0.1, 0.5, 1]) for (const doppler of [0, -2.5e-5, -5e-5]) for (const moderator of [0, -2e-4, -4e-4]) for (let b = 0; b < 32; b++) {
    const set = { rod: b & 1, load: b & 2 ? 1.1 : 0, pump: !(b & 4), speed: b & 8 ? 1.1 : 0.5, auto: !!(b & 16) }, e = compile({ ...S, start, doppler, moderator, schedule: [{ at: 1, set }] }), s = initial(e); let end = '続く';
    for (let i = 0; i < 600 * 200; i++) { apply(e, s); const ev = tick(e, s); if (!ev || ![s.n, s.tf, s.tm, s.ts, s.w, s.p, s.pl, ...s.c, ...s.d].every((v) => Number.isFinite(v) && v > 0)) { bad++; break; } const q = reactivity(e, s.rod, s.drop, s.tf, s.tm); top = Math.max(top, (q.rods + q.doppler + q.moderator) * 1e5); const l = ev.find((x) => x.startsWith('limit')); if (l) { end = l; over = Math.max(over, s.p - e.safety, -margin(e, s)); break; } }
    count++; ends[end] = (ends[end] ?? 0) + 1;
  }
  console.log('操作の端', count, '計算できない・有限でない・0 以下', bad, JSON.stringify(ends), '反応度の最大', top.toFixed(1), '圧力（MPa）か余裕（℃）の行き過ぎ', over.toFixed(4));
}
