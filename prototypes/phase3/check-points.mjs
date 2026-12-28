// 波形に残す点の数（設計書 7.8、付録 F.8）と、でたらめな操作での、遅発中性子と崩壊熱の群の最大（7.6 の範囲を決める）
import { thermalPower } from '../../src/engine/kinetics.ts';
import { EXPERIMENTS, partsOf, plantOf, run, startOf } from './model.mjs';
const ROOM = { power: 0.0005, neutron: 0.0005, electric: 0.0005, rho: 1e-6, fuel: 0.2, pressure: 2000, void: 0.0002, flow: 0.0005 };
const KEYS = Object.keys(ROOM);
function thinner() { const kept = []; let last = null, slopes = []; const open = (p) => { kept.push(p); slopes = KEYS.map(() => [-Infinity, Infinity]); };
  return { add(p) { if (!last) open(p); else { let a = kept.at(-1); const slope = (k, shift = 0) => (p[k] + shift - a[k]) / (p.tick - a.tick); if (KEYS.some((k, i) => slope(k) < slopes[i][0] || slope(k) > slopes[i][1])) { open(last); a = last; } slopes = slopes.map(([l, h], i) => [Math.max(l, slope(KEYS[i], -ROOM[KEYS[i]])), Math.min(h, slope(KEYS[i], ROOM[KEYS[i]]))]); } last = p; }, end() { if (last !== kept.at(-1)) kept.push(last); return kept.length - 1; } }; }
for (const [id, { change, acts }] of Object.entries(EXPERIMENTS)) for (const long of [1, 60, 600]) {
  const plant = plantOf(change); let one = thinner(), all = 0, most = 0; const cut = new Set(acts.map(([t]) => t * 200));
  const close = () => { const n = one.end(); all += n; most = Math.max(most, n); one = thinner(); };
  run(plant, acts, 600, 0.1, (s) => { const power = thermalPower(plant.kinetics, s.neutron, s.decay); const steam = (s.valve * s.pressure) / plant.p0; const p = { tick: s.tick, power, neutron: s.neutron, electric: s.scram && steam < 0.25 ? 0 : steam, rho: partsOf(plant, s).total, fuel: s.fuel, pressure: s.pressure, void: s.void, flow: s.flow }; one.add(p); if (s.tick > 0 && (s.tick % (long * 200) === 0 || cut.has(s.tick))) { close(); one.add(p); } });
  console.log(id, `${long} 秒ずつ`, '点', all, '1 件の最大', most);
}
