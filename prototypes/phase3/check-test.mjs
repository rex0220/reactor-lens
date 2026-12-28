// タービンの弁が閉まった試験（NEA/NSC/DOC(2001)1）との照合。泡のつぶれやすさを、出力の山に合わせて決める（付録 F.1）
import { advance, plantOf, startOf, VALUES, voidAt } from './model.mjs';
const POWER = 2030 / 3293, FLOW = 10445 / 12915, P = 6.79847;
console.log('釣り合いの泡の割合（出典 30.4%）', [1.2, 1.33, 1.4, 1.5].map((slip) => `${slip}: ${(voidAt({ ...VALUES, slip }, POWER / FLOW, P * 1e6) * 100).toFixed(2)}% 定格 ${(voidAt({ ...VALUES, slip }, 1, 7.03e6) * 100).toFixed(1)}%`).join(' / '), 'クオリティー', (0.129 * POWER / FLOW).toFixed(4), '（出典 0.097）');
const ramp = (points) => (t) => { for (let i = 1; i < points.length; i += 1) if (t < points[i][0]) { const [[a, x], [b, y]] = [points[i - 1], points[i]]; return t <= a ? x : x + ((y - x) * (t - a)) / (b - a); } return points.at(-1)[1]; };
const closing = ramp([[0, 1], [0.054, 0.99], [0.066, 0.86], [0.078, 0.32], [0.086, 0.145], [0.096, 0]]);
const opening = ramp([[0, 0], [0.072, 0.0041], [0.138, 0.0897], [0.222, 0.157], [0.3, 0.295], [0.504, 0.628], [0.672, 0.882], [0.846, 1]]);
export function test(change = {}, delay = 0.43) {
  const plant = plantOf({ beta: 552.6, start: POWER, powerHigh: 0.95, pressureHigh: 99, ...change });
  const { v } = plant;
  plant.start.pressure = P * 1e6; plant.start.valve = (POWER * plant.p0) / (P * 1e6);
  plant.start.void = voidAt(v, POWER / FLOW, P * 1e6);
  let s = { ...startOf(plant), flow: FLOW, controls: { rod: v.rod, flow: FLOW, valve: null, autoScram: true } };
  const steam = (442.17 / 1686) * 1; // バイパス弁 9 個 ÷ 定格の蒸気
  const forced = (t) => plant.start.valve * closing(t - delay) + steam * opening(t - delay);
  const top = { neutron: 0, pressure: 0 }; let scramAt = null, early = 0;
  while (s.tick * plant.dt < 5) {
    const r = advance(plant, s, forced);
    if (typeof r === 'string') return r;
    s = r.state;
    const t = s.tick * plant.dt;
    if (s.neutron > top.neutron) Object.assign(top, { neutron: s.neutron, at: t });
    if (s.pressure > top.pressure) Object.assign(top, { pressure: s.pressure, when: t });
    if (t <= 1.5) early = Math.max(early, s.pressure);
    if (s.scram && scramAt === null) scramAt = s.scram.tick * plant.dt;
    if (r.end) return `端 ${r.end} ${t}`;
  }
  return `出力の山 ${(top.neutron * 100).toFixed(0)}%（${top.at.toFixed(2)} 秒）圧力の山 ${(top.pressure / 1e6).toFixed(3)} MPa（${top.when.toFixed(1)} 秒。1.5 秒まで ${(early / 1e6).toFixed(3)}） スクラム ${scramAt?.toFixed(3)} 秒`;
}
console.log('出典: 出力の山 279%、圧力の山 7.157 MPa、スクラム 0.63 秒');
for (const collapse of [1.0, 1.2, 1.25, 1.3, 1.35]) console.log('つぶれやすさ', collapse, test({ collapse }));
for (const steam of [224, 336]) for (const mix of [0.5, 2]) console.log('蒸気', steam, '混ざり', mix, test({ steam, mix }));
