// 始めの釣り合いが、どの出力でも変わらないか（TST-14）。係数が正だと、丸め誤差のずれが育つ（付録 F.8）
import { plantOf, run } from './model.mjs';
let worst = 0;
for (const start of [0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9, 1]) for (const decay of [true, false]) for (const [v, d] of [[-100, -1.8], [-150, -5], [-150, 0], [0, 0], [0, -5], [-20, -0.5]]) {
  const plant = plantOf({ start, decay, void: v, doppler: d }); let far = 0;
  const r = run(plant, [], 600, 1, (s) => { far = Math.max(far, Math.abs(s.neutron / start - 1), Math.abs(s.pressure / plant.start.pressure - 1)); });
  if (far > worst) { worst = far; console.log(start, decay, v, d, far.toExponential(2), r.events.length); }
}
console.log('いちばん大きいずれ', worst.toExponential(2));
for (const v of [20, 40, 50, 60, 80, 100]) for (const start of [1, 0.5]) { const plant = plantOf({ void: v, start }); let at = null, at1 = null; const r = run(plant, [], 3600, 0.1, (s) => { const x = Math.abs(s.neutron / start - 1); if (x > 1e-3) at ??= s.tick / 200; if (x > 1e-2) at1 ??= s.tick / 200; }); console.log('係数', v, '始め', start, 'ずれが 0.1% を超える', at, '1%', at1, JSON.stringify(r.events), (r.state.neutron * 100).toFixed(1)); }
const t = performance.now(); const plant = plantOf(); run(plant, [], 600, 600); console.log('600 秒ぶんの計算', (performance.now() - t).toFixed(0), 'ms');
