// キセノンの式を、NRC の教材の図から読んだ値と比べる（PHY-13）。出力を決めて、式だけを進める
import { HOUR, plantOf, slowOf, VALUES } from './model.mjs';
const slow = slowOf(plantOf(), 0), pct = (a, b) => `${(((a - b) / b) * 100).toFixed(1)}%`;
for (const [n, figure] of [[1, 2840], [0.8, 2740], [0.5, 2390], [0.2, 1500], [0.1, 920]]) { const v = VALUES.worth * slow.equilibrium(n); console.log(`釣り合い ${n * 100}%: 式 ${v.toFixed(0)} 図 ${figure} (${pct(v, figure)})`); }
for (const [n, figure] of [[1, 5040], [0.8, 4260], [0.5, 3050]]) {
  let [i, x, top, at] = [n, slow.equilibrium(n), 0, 0]; const dt = 1;
  for (let t = 0; t < 40 * HOUR; t += dt) { x += dt * (slow.gain * slow.shareI * i - slow.lamX * x); i *= Math.exp(-slow.lamI * dt); if (x > top) [top, at] = [x, t + dt]; }
  console.log(`${n * 100}% から止めた山: 式 ${(VALUES.worth * top).toFixed(0)} 図 ${figure} (${pct(VALUES.worth * top, figure)})、${(at / HOUR).toFixed(2)} 時間後、40 時間後 ${(VALUES.worth * x).toFixed(0)}`);
}
