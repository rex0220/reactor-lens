// 波形に残す点の数（設計書 8.8、付録 G.9）。起動だけ、核分裂の出力の対数も残す
// 使い方: … check-points.mjs approach|cross|loads 1 件の長さ（秒） 対数の許すずれ（10 の何乗か）
import { build, boilingMargin, currentReactivity, rho, run, thermalPower } from './model.mjs';
const [kind, length, wide] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
const CASES = {
  approach: [[[10, { rod: 0.6 }], [310, { rod: 0.54 }], [610, { rod: 0.5 }]], 3600],
  cross: [[[10, { rod: 0.42 }]], 3600],
  loads: [[[10, { rod: 0.42 }], [3600, { load: 0.05 }], [5400, { load: 0.1 }]], 7200],
};
const TOLERANCE = { power: 0.0005, neutron: 0.0005, reactivity: 1e-6, fuel: 0.2, water: 0.02, pressure: 2000, level: wide };
const KEYS = Object.keys(TOLERANCE);
const by = Object.fromEntries(KEYS.map((key) => [key, 0]));
const made = build();
const { plant } = made;
let [kept, last, bounds, count, most, total] = [null, null, null, 0, 0, 0];
const open = (point) => { kept = point; bounds = KEYS.map(() => [-Infinity, Infinity]); count += 1; };
run(made, CASES[kind][0], CASES[kind][1], (now) => {
  if (now.tick % 20 !== 0) return;
  const point = { tick: now.tick, power: thermalPower(plant.kinetics, now.neutron, now.decay), neutron: now.neutron, reactivity: rho(plant, now), fuel: now.fuel, water: now.water, pressure: now.pressure, level: Math.log10(now.neutron) };
  if (last === null) open(point);
  else {
    const slope = (key, shift = 0) => (point[key] + shift - kept[key]) / (point.tick - kept.tick);
    const broken = KEYS.find((key, i) => slope(key) < bounds[i][0] || slope(key) > bounds[i][1]);
    if (broken) { by[broken] += 1; open(last); }
    bounds = bounds.map(([low, high], i) => [Math.max(low, slope(KEYS[i], -TOLERANCE[KEYS[i]])), Math.min(high, slope(KEYS[i], TOLERANCE[KEYS[i]]))]);
    if (now.tick % (length * 200) === 0) { total += count; most = Math.max(most, count); count = 0; open(point); }
  }
  last = point;
});
console.log(`${kind} ${length} 秒ずつ 許すずれ ${wide}: 点 ${total}、1 件の最大 ${most}  引き直したわけ ${JSON.stringify(by)}`);
