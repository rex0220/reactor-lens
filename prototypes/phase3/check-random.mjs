// でたらめな操作（TST-13、付録 F.6）。使い方: check-random.mjs 種 件数
import { heats, partsOf, plantOf, run, set, scram } from './model.mjs';
let seed = Number(process.argv[2] ?? 1) * 7919; const count = Number(process.argv[3] ?? 100);
const rand = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (list) => list[Math.floor(rand() * list.length)];
const ends = {}, range = {}; let worst = 0, back = -Infinity, reopened = 0;
const add = (key, x, who) => { const r = (range[key] ??= [Infinity, -Infinity]); if (x < r[0]) r[0] = x; if (x > r[1]) [r[1], r[2]] = [x, who]; };
for (let i = 0; i < count; i += 1) {
  const change = { void: pick([-150, 100, 100, -100, -150 + 250 * rand()]), doppler: pick([-5, 0, -1.8, -5 * rand()]), start: pick([1, 0.1, 0.1 + 0.9 * rand()]), decay: rand() < 0.8 };
  const plant = plantOf(change); const acts = []; const isAuto = rand() < 0.3;
  if (!isAuto) acts.push([0, set({ autoScram: false })]);
  for (let t = 1; t < 600; t += pick([0.5, 5, 20, 60]) * (0.5 + rand())) acts.push([t, pick([set({ rod: pick([0, 1, rand(), 0.3 * rand()]) }), set({ rod: 0.3 * rand() }), set({ flow: pick([0.6, 1.02, 0.6 + 0.42 * rand()]) }), set({ valve: pick([null, 0, 1.1, 1.1 * rand()]) }), set({ valve: null }), ...(rand() < 0.1 ? [scram] : [])])]);
  const who = JSON.stringify(change);
  const r = run(plant, acts, 600, 0, (s) => { add('泡', s.void, who); add('圧力', s.pressure / 1e6, who); add('出力', s.neutron, who); add('反応度', partsOf(plant, s).total * 1e5, who); add('クオリティー', (0.129 * heats(plant, s).core) / plant.Q / s.flow, who); add('燃料', s.fuel - 273.15, who); add('遅発の群', Math.max(...s.precursors)); add('遅発の群の最小', Math.min(...s.precursors)); if (s.decay.length) add('崩壊熱の群', Math.max(...s.decay)); add('水が沸き始める圧力', s.boilingPressure / 1e6, who); add('蒸気と水の圧力の差', (s.pressure - s.boilingPressure) / 1e6, who);
    if (s.scram && (s.tick - s.scram.tick) / 200 > 5) back = Math.max(back, partsOf(plant, s).total * 1e5); });
  ends[r.over ?? (r.state.scram ? 'スクラムして 600 秒' : '600 秒')] = (ends[r.over ?? (r.state.scram ? 'スクラムして 600 秒' : '600 秒')] ?? 0) + 1;
  worst = Math.max(worst, Math.abs(r.residual));
  if (r.events.filter(([k]) => k === 'relief-open').length > 3) reopened += 1;
}
console.log(JSON.stringify({ ends, worst, back, reopened, range }));
