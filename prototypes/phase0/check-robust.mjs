// 仮の値を 20% ずつ増減した全部の組み合わせで、結末が変わらないか（TST-03）
import { STANDARD as S, compile, run, margin } from './model.mjs';
const V = [(d, f) => (d.cf *= f), (d, f) => (d.cm *= f), (d, f) => (d.cs *= f), (d, f) => (d.tf = 308 + 342 * f), (d, f) => (d.ts = 308 - 33 * f), (d, f) => (d.doppler *= f), (d, f) => (d.moderator *= f), (d, f) => (d.expansion *= f), (d, f) => (d.relief *= f), (d, f) => (d.spray *= f), (d, f) => (d.coast *= f), (d, f) => (d.dumpSlope *= f)];
const [name, set, seconds = '60', part = '0/1'] = process.argv.slice(2), [pi, pn] = part.split('/').map(Number), change = JSON.parse(set), out = {}; let mm = 99, mx = 0, mp = 0, opens = 0;
for (let b = pi; b < 1 << V.length; b += pn) {
  const d = { ...S, schedule: [{ at: 1, set: change }] }; V.forEach((v, i) => v(d, b >> i & 1 ? 1.2 : 0.8));
  const e = compile(d, 100); const r = run(e, +seconds, (s) => { if (s.tick % 10 === 0) mm = Math.min(mm, margin(e, s)); if (s.n > mx) mx = s.n; if (s.p > mp) mp = s.p; });
  const o = r.log.filter((x) => x[0] === 'relief-open').length; opens = Math.max(opens, o);
  const k = [r.log.find((x) => x[0].startsWith('scram'))?.[0] ?? 'スクラムなし', o ? '弁' : '弁なし', r.log.find((x) => x[0].startsWith('limit'))?.[0] ?? ''].join('・'); out[k] = (out[k] ?? 0) + 1;
}
console.log(name, JSON.stringify(out), `最大n ${(mx * 100).toFixed(1)}% 最大P ${mp.toFixed(2)} 余裕の最小 ${mm.toFixed(1)} 弁の回数 ${opens}`);
