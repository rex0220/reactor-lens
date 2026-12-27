// 波形に残す点の数（設計書 6.8）。0.1 秒ごとの値を、直線で結んでも許すずれより離れない点だけにする。決まりは src/ui/model/line.ts と同じ
// 使い方: … check-points.mjs 実験 1 件の長さ（秒）
import { SAMPLES } from './check-samples.mjs';
import { inspect, partsOf, plantOf, run, slowOf } from './model.mjs';
const [kind, length] = [process.argv[2], Number(process.argv[3])];
const TOLERANCE = { power: 0.0005, neutron: 0.0005, electric: 0.0005, reactivity: 0.1, fuel: 0.2, water: 0.02, pressure: 2000, iodine: 0.001, xenon: 0.001, out: 0.1, boron: 0.05 };
const KEYS = Object.keys(TOLERANCE);
const { boron, act, end } = SAMPLES[kind], plant = plantOf(() => {}, 10), slow = slowOf(plant, boron);
let kept, last = null, bounds, count = 0, most = 0, total = 0; const by = Object.fromEntries(KEYS.map((k) => [k, 0]));
const open = (p) => { kept = p; bounds = KEYS.map(() => [-Infinity, Infinity]); count += 1; };
run(plant, slow, [[10, act]], end, 0.1, (s) => {
  const r = inspect(plant, s), p = partsOf(plant, slow, s);
  const point = { tick: s.tick, power: r.power / 3e9, neutron: s.neutron, electric: r.electric / 1e9, reactivity: p.total, fuel: s.fuel, water: s.water, pressure: s.pressure, iodine: s.iodine, xenon: s.xenon, out: p.out, boron: s.boron };
  if (last === null) open(point);
  else {
    const slope = (k, shift = 0) => (point[k] + shift - kept[k]) / (point.tick - kept.tick);
    const broken = KEYS.find((k, i) => slope(k) < bounds[i][0] || slope(k) > bounds[i][1]);
    if (broken) { by[broken] += 1; open(last); }
    bounds = bounds.map(([a, b], i) => [Math.max(a, slope(KEYS[i], -TOLERANCE[KEYS[i]])), Math.min(b, slope(KEYS[i], TOLERANCE[KEYS[i]]))]);
    if (point.tick % (length * 10) === 0) { total += count; most = Math.max(most, count); count = 0; open(point); }
  }
  last = point;
});
console.log(kind, `${length} 秒ずつ`, `点 ${total}、1 件の最大 ${most}`, '引き直したわけ', JSON.stringify(by));
