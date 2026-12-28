// 製品の沸騰水型の計算（src/engine/bwr/）を、試作（model.mjs）と、同じ操作で並べて動かし、すべての刻みで比べる（付録 C.21）。使い捨て。
// 使い方: node --import ../phase1/hooks.mjs check-product.mjs
import { createSession, parsePlant } from '../../src/engine/index.ts';
import { bwrJson } from './bwr-json.mjs';
import { plantOf, run, scram, set } from './model.mjs';

/** 名前、試作の値、製品の定義、操作（秒と、製品の操作。`scram` は手動のスクラム）、終わり（秒） */
const CASES = [
  ['定格運転', {}, {}, {}, [], 600],
  ['流量を下げる', {}, {}, {}, [[10, { flow: 0.6 }]], 600],
  ['弁を絞る', {}, {}, {}, [[10, { valve: 0.95 }]], 600],
  ['正のボイド係数', { void: 100 }, { void: 100 }, {}, [[10, { rod: 0.145 }]], 600],
  ['係数 +10', { void: 10 }, { void: 10 }, {}, [[10, { rod: 0.145 }]], 600],
  ['手動のスクラム、崩壊熱なし', { void: -150, doppler: -5, decay: false }, { void: -150, doppler: -5, decayHeat: false }, {}, [[10, { scram: true }], [100, { flow: 0.6 }], [300, { flow: 1.02 }]], 600],
  ['逃がし弁が開く', {}, {}, { autoScram: false }, [[1, { valve: 0 }]], 600],
  ['調整へ戻す', {}, {}, { autoScram: false }, [[1, { valve: 0.7 }], [60, { valve: null }]], 300],
  ['即発臨界の手前', { void: 100, doppler: 0, start: 0.1 }, { void: 100, doppler: 0 }, { power: 10, autoScram: false }, [[1, { rod: 0 }]], 600],
  ['弁を開け過ぎる', {}, {}, {}, [[1, { valve: 1.1 }]], 600],
];
for (const [name, change, core, start, acts, end] of CASES) {
  const old = [];
  const plant = plantOf(change);
  const first = start.autoScram === false ? [[0, set({ autoScram: false })]] : [];
  const made = run(plant, [...first, ...acts.map(([at, act]) => [at, act.scram ? scram : set(act)])], end, 0, (s) => old.push(s));
  const { plant: product } = parsePlant(bwrJson(core, start));
  const now = [];
  const session = createSession(product);
  const queue = [...acts];
  const events = [];
  let energy = 0;
  while (session.current.state.tick < end * 200) {
    while (queue.length > 0 && queue[0][0] * 200 <= session.current.state.tick) session.control(queue.shift()[1]);
    const run2 = session.startStep(0.1, { onState: (s) => now.push(s) });
    const result = run2.next();
    if (result.kind !== 'done') { events.push([result.kind, result.reason]); break; }
    events.push(...result.events.map((e) => [e.kind + (e.reason ? ` ${e.reason}` : ''), e.tick / 200]));
    energy = Math.max(energy, Math.abs(session.current.energy.residual));
  }
  const byTick = new Map(now.map((s) => [s.tick, s]));
  const worst = {};
  let count = 0;
  for (const a of old) {
    const b = byTick.get(a.tick);
    if (!b) continue;
    count += 1;
    const see = (key, x, y, scale) => { const d = Math.abs(x - y) / scale; if (!(d <= (worst[key]?.[0] ?? -1))) worst[key] = [d, a.tick / 200]; };
    see('中性子', a.neutron, b.neutron, a.neutron); see('燃料', a.fuel, b.fuel, a.fuel); see('泡', a.void, b.void, 1); see('圧力', a.pressure, b.pressure, a.pressure);
    see('沸き始め', a.boilingPressure, b.boilingPressure, a.pressure); see('流量', a.flow, b.flow, 1); see('弁', a.valve, b.valve, 1); see('棒', a.rod, b.rod, 1);
  }
  console.log(`${name}: ${count} 点。差の最大 ${Object.entries(worst).map(([k, [d, at]]) => `${k} ${d.toExponential(1)}（${at.toFixed(2)} s）`).join('、')}。収支の残り 製品 ${energy.toExponential(1)} J、試作 ${made.residual.toExponential(1)} J`);
  console.log('  試作', JSON.stringify(made.events.map(([k, t]) => [k, +t.toFixed(4)])));
  console.log('  製品', JSON.stringify(events.map(([k, t]) => [k, typeof t === 'number' ? +t.toFixed(4) : t])));
}
