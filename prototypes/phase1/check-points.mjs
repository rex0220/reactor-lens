// 波形に残す点の数と、結んだ線のずれ（設計書 5.8）。使い方: node --import ./hooks.mjs check-points.mjs
import { advance, initialState } from '../../src/engine/index.ts';
import { applyChange } from '../../src/engine/state.ts';
import { plantOf, section, thinner, TOLERANCE, values } from './trace.mjs';

const EVERY = 20; // 0.1 秒ごとに見る
const cases = [
  ['定格運転', plantOf('steady-1'), {}],
  ['抜く', plantOf('rod-out-1'), {}],
  ['負荷 90%', plantOf('load-drop-1'), {}],
  ['ポンプ停止', plantOf('pump-stop-1'), {}],
  ['抜く・係数 0', plantOf('rod-out-1', (j) => Object.assign(j.core, { doppler: 0, moderator: 0 })), {}],
  ['負荷 10%', plantOf('load-drop-1', (j) => (j.schedule[0].set.load = 10)), {}],
];
for (const [name, plant] of cases) {
  for (const length of [1, 60, 600]) {
    let state = initialState(plant);
    let [records, points, most] = [0, 0, 0];
    const worst = TOLERANCE.map(() => 0);
    while (state.tick < 3600 * 200) {
      const line = thinner();
      const all = [];
      const result = section(plant, state, length, (s, isEdge) => {
        const point = [s.tick, ...values(plant, s)];
        all.push(point);
        if (isEdge || s.tick % EVERY === 0) line.add(point);
      });
      if (!result) break;
      const same = advance(plant, state, length);
      if (JSON.stringify(same.state) !== JSON.stringify(result.state)) throw new Error('advance() と違う');
      const kept = line.end();
      let k = 0;
      for (const p of all) {
        while (k + 2 < kept.length && kept[k + 1][0] <= p[0]) k += 1;
        const [a, b] = [kept[k], kept[k + 1] ?? kept[k]];
        const f = b[0] > a[0] ? (p[0] - a[0]) / (b[0] - a[0]) : 0;
        TOLERANCE.forEach((_, i) => (worst[i] = Math.max(worst[i], Math.abs(a[i + 1] + f * (b[i + 1] - a[i + 1]) - p[i + 1]))));
      }
      records += 1;
      points += kept.length;
      most = Math.max(most, kept.length);
      state = result.state;
    }
    console.log(`${name} ${length} 秒ずつ: ${(state.tick / 200).toFixed(1)} 秒まで、記録 ${records}、点 ${points}（1 件に最大 ${most}）、ずれ ${worst.map((w) => w.toFixed(3)).join(' ')}`);
  }
}
