// 波形に残す点の数（付録 H.7）。いまの値に、棒の位置と目標の温度を足す。使い方: … check-points.mjs step|zero|night 1 件の長さ（秒） 棒の許すずれ
import { build, currentReactivity, DROP, goalOf, HOUR, nightOps, run, thermalPower, totalReactivity } from './model.mjs';
const [kind, length, rodRoom] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
const night = kind === 'night';
const plant = build({ night, changes: kind === 'zero' ? [['core.doppler', 0], ['core.moderator', 0]] : [] });
const TOLERANCE = { power: 0.0005, neutron: 0.0005, reactivity: 1e-6, fuel: 0.2, water: 0.02, pressure: 2000, ...(night ? { iodine: 0.001, xenon: 0.001 } : {}) };
const count = (tolerance) => {
  const KEYS = Object.keys(tolerance);
  let [kept, last, bounds, n, most, total] = [null, null, null, 0, 0, 0];
  const by = Object.fromEntries(KEYS.map((key) => [key, 0]));
  const open = (point) => { kept = point; bounds = KEYS.map(() => [-Infinity, Infinity]); n += 1; };
  return { by, end: () => [total + n, Math.max(most, n)], add(point) {
    if (last === null) open(point);
    else {
      const slope = (key, shift = 0) => (point[key] + shift - kept[key]) / (point.tick - kept.tick);
      const broken = KEYS.find((key, i) => slope(key) < bounds[i][0] || slope(key) > bounds[i][1]);
      if (broken) { by[broken] += 1; open(last); }
      bounds = bounds.map(([low, high], i) => [Math.max(low, slope(KEYS[i], -tolerance[KEYS[i]])), Math.min(high, slope(KEYS[i], tolerance[KEYS[i]]))]);
      if (point.tick % (length * 200) === 0) { total += n; most = Math.max(most, n); n = 0; open(point); }
    }
    last = point;
  } };
};
const [old, wide] = [count(TOLERANCE), count({ ...TOLERANCE, rod: rodRoom, goal: 0.02 })];
run(plant, night ? nightOps() : DROP, night ? 24 * HOUR : HOUR, (now) => {
  if (now.tick % 20 !== 0) return;
  const point = { tick: now.tick, power: thermalPower(plant.kinetics, now.neutron, now.decay), neutron: now.neutron, reactivity: totalReactivity(currentReactivity(plant, now)), fuel: now.fuel, water: now.water, pressure: now.pressure, rod: now.rod, goal: goalOf(plant, now.load), iodine: now.slow?.iodine, xenon: now.slow?.xenon };
  old.add(point); wide.add(point);
});
console.log(`${kind} ${length} 秒ずつ、棒 ${rodRoom}: いまの値だけ 計 ${old.end()[0]}・最大 ${old.end()[1]} → 足すと 計 ${wide.end()[0]}・最大 ${wide.end()[1]}`, JSON.stringify(wide.by));
