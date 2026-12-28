// 刻みの長さの誤差（TST-11、付録 F.4）。5 ミリ秒と、0.625 ミリ秒を、0.1 秒ごとに比べる
import { EXPERIMENTS, plantOf, run, set } from './model.mjs';
const CASES = { ...EXPERIMENTS,
  '弁を閉める・スクラムなし': { change: {}, acts: [[1, set({ autoScram: false, valve: 0 })]], end: 200 },
  '係数 +100・+212 pcm・スクラムなし': { change: { void: 100 }, acts: [[1, set({ autoScram: false, rod: 0 })]], end: 60 },
  '係数 -150・流量を戻す': { change: { void: -150 }, acts: [[1, set({ flow: 0.6 })], [120, set({ flow: 1.02 })]], end: 240 },
  '調整へ戻す': { change: {}, acts: [[1, set({ valve: 0.9, autoScram: false })], [30, set({ valve: null })]], end: 90 },
};
const KEYS = { neutron: (s) => s.neutron, fuel: (s) => s.fuel - 273.15, void: (s) => s.void, pressure: (s) => s.pressure, flow: (s) => s.flow };
for (const [id, { change, acts, end }] of Object.entries(CASES)) {
  const traces = [200, 1600].map((tps) => { const plant = plantOf(change, tps); const at = []; const r = run(plant, acts, Math.min(end, 200), 0.1, (s) => at.push(s)); return { at, r }; });
  const [a, b] = traces; const worst = {};
  for (let i = 0; i < Math.min(a.at.length, b.at.length); i += 1) for (const [k, f] of Object.entries(KEYS)) { const [x, y] = [f(a.at[i]), f(b.at[i])]; const d = Math.abs(x - y) / Math.max(Math.abs(y), k === 'neutron' ? 1e-3 : 1e-9); if (!(d <= (worst[k]?.d ?? 0))) worst[k] = { d, t: i / 10 }; }
  console.log(id, Object.entries(worst).map(([k, { d, t }]) => `${k} ${(d * 100).toFixed(4)}%（${t}）`).join(' '), JSON.stringify(a.r.events), JSON.stringify(b.r.events.map(([k, t]) => [k, +t.toFixed(4)])));
}
