// 計算の途中を見る重さ（設計書 5.3 の 2、AD-29、付録 D.1）。使い方: node --import ./hooks.mjs check-watch.mjs
import { advance, initialState, inspect } from '../../src/engine/index.ts';
import { advanceTick } from '../../src/engine/tick.ts';
import { glance } from './story.mjs';
import { plantOf } from './trace.mjs';

const plant = plantOf('rod-out-1');
const from = advance(plant, initialState(plant), 600).state;
const freeze = (s) => { Object.freeze(s.precursors); Object.freeze(s.decay); Object.freeze(s); };
let [most, sum] = [0, 0];
const read = (s) => { const { power, rho } = glance(plant, s); if (power > most) most = power; sum += rho; };
const CASES = {
  '見ない': () => {},
  '刻みごとに、数値だけ': read,
  '刻みごとに数値、0.1 秒ごとに凍結した状態（AD-29）': (s) => { read(s); if (s.tick % 20 === 0) { freeze(s); sum += inspect(plant, s).fuel; } },
  '刻みごとに、凍結した状態': freeze,
  '刻みごとに、凍結した状態と inspect()': (s) => { freeze(s); sum += inspect(plant, s).power; },
};
const times = Object.fromEntries(Object.keys(CASES).map((name) => [name, []]));
for (let round = 0; round < 12; round += 1) for (const [name, watch] of Object.entries(CASES)) {
  const start = performance.now();
  let state = from;
  for (let i = 0; i < 120_000; i += 1) { ({ state } = advanceTick(plant, state)); watch(state); }
  times[name].push(performance.now() - start);
}
for (const [name, list] of Object.entries(times)) console.log(`${name}: 10 分の区間で ${list.slice(2).sort((a, b) => a - b)[5].toFixed(0)} ms`);
if (!Number.isFinite(sum)) throw new Error('値がおかしい');
