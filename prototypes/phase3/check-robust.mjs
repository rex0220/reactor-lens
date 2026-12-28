// 仮の値と 2 つの係数を ±20% 増減した、全部の組み合わせ（TST-12、付録 F.3）。使い方: check-robust.mjs 実験 何番目 全部でいくつ
import { boilingPoint } from '../../src/engine/constants.ts';
import { EXPERIMENTS, partsOf, plantOf, run, set, VALUES } from './model.mjs';
const BASE = boilingPoint(VALUES.pressure * 1e6) - 273.15;
/** 12 個。燃料の温度は、水との差を増減する */
export const CORNERS = ['fuel', 'capacity', 'doppler', 'void', 'slip', 'lag', 'collapse', 'water', 'steam', 'mix', 'valveLag', 'rodWorth'];
export const cornerOf = (mask, size = 0.2) => Object.fromEntries(CORNERS.map((key, bit) => { const x = (mask >> bit) & 1 ? 1 + size : 1 - size; return [key, key === 'fuel' ? BASE + (VALUES.fuel - BASE) * x : VALUES[key] * x]; }));
const minus = { change: {}, acts: EXPERIMENTS['bwr-void-1'].acts, fixed: false };
const small = { change: { void: 20 }, acts: minus.acts };
const CASES = { steady: EXPERIMENTS['bwr-steady-1'], small, flow: EXPERIMENTS['bwr-flow-1'], valve: EXPERIMENTS['bwr-valve-1'], plus: EXPERIMENTS['bwr-void-1'], minus };
const [name, part = '0', parts = '1', tps = '50'] = process.argv.slice(2);
// 弁を絞った後の開きと速さを替えたもの。名前は valve:0.97:0.0025 の形
if (name?.startsWith('valve:')) { const [, to, rate] = name.split(':').map(Number); CASES[name] = { change: { valveRate: rate }, acts: [[10, set({ valve: to })]] }; }
if (name in CASES) {
  const { acts, change } = CASES[name];
  const seen = {}, range = {};
  const add = (key, x) => { const r = (range[key] ??= [Infinity, -Infinity]); r[0] = Math.min(r[0], x); r[1] = Math.max(r[1], x); };
  for (let mask = Number(part); mask < 4096; mask += Number(parts)) {
    if (change.void !== undefined && (mask >> 3) & 1) continue; // 決めた係数は、増減しない（P50）
    const plant = plantOf({ ...cornerOf(mask), ...change }, Number(tps));
    let top = 0, low = 9, trip = null;
    const r = run(plant, acts, 300, 0, (s) => { if (!s.scram) { top = Math.max(top, s.neutron); low = Math.min(low, s.neutron); } else trip ??= s; });
    const key = r.events.map(([kind]) => kind).join('・') || 'なし';
    seen[key] = (seen[key] ?? 0) + 1;
    add('山', top * 100); add('谷', low * 100);
    if (trip) { add('スクラム（秒後）', r.events[0][1] - 10); add('その直前の出力', top * 100); add(`${key} の秒`, r.events[0][1] - 10); } else { add('終わりの出力', r.state.neutron * 100); add('終わりの泡', r.state.void * 100); add('底からの戻り', (r.state.neutron - low) * 100); add('山と終わりの差', (top - r.state.neutron) * 100); add('終わりの反応度', partsOf(plant, r.state).total * 1e5); add('燃料の動き', r.state.fuel - plant.start.fuel); }
    add('泡の増え（ポイント）', ((trip ?? r.state).void - plant.start.void) * 100); add('圧力の動き', ((trip ?? r.state).pressure - plant.start.pressure) / 1e6);
  }
  console.log(JSON.stringify({ name, seen, range }));
}
