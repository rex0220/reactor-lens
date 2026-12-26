// 結末と見どころの動きが、12 個の値を 20% ずつ増減した 4,096 通りで変わらないか（TST-03）。合否の幅は設計書 3.8
// 引数: 定格・抜く・負荷・ポンプ のどれか、何番目の組か/組の数、1 秒の刻みの数（無ければ 200）
import { STANDARD as S, compile, run, initial, heat, margin, reactivity } from './model.mjs';
export const V = [(d, f) => (d.cf *= f), (d, f) => (d.cm *= f), (d, f) => (d.cs *= f), (d, f) => (d.tf = 308 + 342 * f), (d, f) => (d.ts = 308 - 33 * f), (d, f) => (d.doppler *= f), (d, f) => (d.moderator *= f), (d, f) => (d.expansion *= f), (d, f) => (d.relief *= f), (d, f) => (d.spray *= f), (d, f) => (d.coast *= f), (d, f) => (d.dumpSlope *= f)];
const [name, part, tps = 200] = process.argv.slice(2), [pi, pn] = part.split('/').map(Number);
const [set, after] = { 定格: [{}, 590], 抜く: [{ rod: 0.17 }, 900], 負荷: [{ load: 0.9 }, 900], ポンプ: [{ pump: false }, 3600] }[name];
const within = (x, a, b) => x >= a && x <= b;
const o = { name, count: 0, 不合格: 0, 例: null, logs: {}, 幅: {} }, put = (k, v) => { const w = (o.幅[k] ??= [Infinity, -Infinity]); w[0] = Math.min(w[0], v); w[1] = Math.max(w[1], v); };
for (let b = pi; b < 1 << V.length; b += pn) {
  const d = { ...S, schedule: [{ at: 10, set }] }; V.forEach((v, i) => v(d, b >> i & 1 ? 1.2 : 0.8));
  const e = compile(d, +tps), a = initial(e); let q = 0, p = 0, mm = 99, mod = -1;
  const r = run(e, 10 + after, (s) => { const h = heat(e, s); if (h > q) q = h; if (s.p > p) p = s.p; if (s.tick % 20 === 0) { mm = Math.min(mm, margin(e, s)); if (s.tm > a.tm) mod = Math.max(mod, e.moderator * (s.tm - a.tm)); } });
  const s = r.s, x = reactivity(e, s.rod, -1, s.tf, s.tm), h = heat(e, s) * 100, sc = r.log.find((y) => y[0].startsWith('scram')), limit = r.log.some((y) => y[0].startsWith('limit'));
  const up = s.tm - a.tm; put('熱出力の最大', q * 100); put('終わりの熱', h); put('圧力の最大', p); put('水の温度の変化', up); put('ドップラー', x.doppler * 1e5); put('減速材', x.moderator * 1e5); put('流量', s.w * 100); put('余裕の最小', mm); if (sc) put('スクラム', sc[1] - 10);
  const ok = !limit && s.tick === (10 + after) * e.tps && {
    定格: () => r.log.length === 0 && ['n', 'tf', 'tm', 'ts', 'w', 'p'].every((k) => Math.abs(s[k] / a[k] - 1) <= 1e-6),
    抜く: () => !sc && within(q, 1.05, 1.15) && within(h, 99.9, 100.1) && up > 1 && x.doppler < 0 && x.moderator < 0,
    負荷: () => !sc && q < 1.0001 && within(h, 89.9, 90.1) && p > 15.55 && up > 1 && x.doppler > 0 && x.moderator < 0,
    ポンプ: () => sc?.[0] === 'scram:low-flow' && within(sc[1] - 10, 0.5, 2) && within(h, 1.2, 1.5) && within(s.w, 0.04, 0.07),
  }[name]();
  const g = [...new Set(r.log.map((y) => y[0]))].filter((y) => y !== 'rods-arrived').join('・') || 'なし'; o.logs[g] = (o.logs[g] ?? 0) + 1; o.count++; if (!ok) { o.不合格++; o.例 ??= b; }
}
for (const k in o.幅) o.幅[k] = o.幅[k].map((v) => +v.toFixed(3));
console.log(JSON.stringify(o));
