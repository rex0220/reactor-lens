// Run の速さごとの、1 件の長さ・計算の重さ・履歴に残る時間（設計書 5.5）。使い方: node --import ./hooks.mjs check-run.mjs
import { performance } from 'node:perf_hooks';
import { DEFAULT_HISTORY_LIMIT, initialState } from '../../src/engine/index.ts';
import { plantOf, section, thinner, values } from './trace.mjs';

const plant = plantOf('pump-stop-1');
const compute = (length, seconds) => {
  let state = initialState(plant);
  let records = 0;
  let longest = 0;
  const start = performance.now();
  while (state.tick < seconds * 200) {
    const line = thinner();
    const at = performance.now();
    ({ state } = section(plant, state, length, (s, isEdge) => {
      if (isEdge || s.tick % 20 === 0) line.add([s.tick, ...values(plant, s)]);
    }));
    line.end();
    longest = Math.max(longest, performance.now() - at);
    records += 1;
  }
  return { records, longest, cost: (performance.now() - start) / (state.tick / 200) };
};
compute(1, 600); // 動かし始めの遅さを除く
for (const [speed, length, seconds] of [[1, 0.1, 120], [10, 1, 1200], [100, 1, 3600], [100, 60, 3600], [1000, 60, 7200], [1000, 600, 7200]]) {
  const { longest, cost } = compute(length, seconds);
  console.log(
    `${speed} 倍・${length} 秒ずつ: 1 件を ${((length / speed) * 1000).toFixed(0)} ms で見せる、計算は 1 件に最大 ${longest.toFixed(1)} ms、CPU の ${((cost * speed) / 10).toFixed(1)}%、` +
      `上限まで ${((DEFAULT_HISTORY_LIMIT * length) / speed / 60).toFixed(1)} 分（計算の中の ${((DEFAULT_HISTORY_LIMIT * length) / 3600).toFixed(1)} 時間）`,
  );
}
