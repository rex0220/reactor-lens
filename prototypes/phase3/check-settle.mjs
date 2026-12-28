// 係数 +10（+8・+12）の増減の 4,096 通りが、操作の何秒後に「落ち着いている」（7.9）に当てはまるか（3RA-03、付録 F.3）。使い方: check-settle.mjs 何番目 全部でいくつ
import { thermalPower } from '../../src/engine/kinetics.ts';
import { ENDS, cornerOf } from './check-robust.mjs';
import { EXPERIMENTS, heats, partsOf, plantOf, run } from './model.mjs';
const [part, parts] = process.argv.slice(2).map(Number); const TPS = 50, { acts } = EXPERIMENTS['bwr-void-1'];
const times = []; let move = 0, left = [Infinity, -Infinity];
for (let mask = part; mask < 4096; mask += parts) {
  const plant = plantOf(cornerOf(mask, { ...ENDS, void: [8, 12] }), TPS); let since = null, calm = null;
  run(plant, acts, 610, 0.1, (s) => {
    if (s.tick <= 10 * TPS) return;
    const h = heats(plant, s), made = plant.Q * thermalPower(plant.kinetics, s.neutron, s.decay), pass = plant.conduct * (s.pressure - s.boilingPressure), rho = partsOf(plant, s).total;
    if (s.tick === 310 * TPS) left = [Math.min(left[0], rho * 1e5), Math.max(left[1], rho * 1e5)];
    const isQuiet = s.rod === s.controls.rod && Math.abs(rho) < 1e-6 && [made - h.core, h.core - h.valve - h.relief - pass, pass].every((x) => Math.abs(x) < 0.5e6);
    since = isQuiet ? (since ?? s.tick) : null;
    if (calm === null && since !== null && s.tick - since >= 10 * TPS) calm = { at: s.tick / TPS - 10, power: made / plant.Q };
    if (calm) move = Math.max(move, Math.abs(made / plant.Q - calm.power) * 100);
  });
  times.push(calm?.at ?? Infinity);
}
console.log(JSON.stringify({ 組: times.length, 落ち着いた秒: [Math.min(...times), Math.max(...times)], '300 秒を過ぎた組': times.filter((t) => t > 300).length, 落ち着かない組: times.filter((t) => t === Infinity).length, '300 秒の反応度（pcm）': left, '落ち着いた後、600 秒までの熱出力の動き（%）': move }));
