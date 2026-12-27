// 「落ち着いている」の条件を比べる（設計書 5.9、付録 D.1）。使い方: node --import ./hooks.mjs check-calm.mjs [乱数の種]
// でたらめな操作の後、操作をせずに 6 分進める。条件に当てはまった 0.1 秒ごとの時点から、60 秒のうちに熱出力がどれだけ動くかを見る
import { initialState, inspect, withControls } from '../../src/engine/index.ts';
import { rangeEnd } from '../../src/engine/state.ts';
import { advanceTick } from '../../src/engine/tick.ts';
import { stores } from './story.mjs';
import { plantOf } from './trace.mjs';

/** 反応度（pcm）と熱の出入りの差（MW）の上限、続く長さ（秒） */
const RULES = [[0.5, 3, 0], [0.5, 3, 10], [0.1, 0.5, 0], [0.1, 0.5, 5], [0.1, 0.5, 10], [0.05, 0.3, 0], [0.05, 0.3, 10]];
const result = RULES.map(() => ({ points: 0, over: 0, worst: 0, where: '' }));
let seed = Number(process.argv[2] ?? 1) * 7919;
const R = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pick = (list) => list[Math.floor(R() * list.length)];
const until = Date.now() + 45_000;
let runs = 0;
while (Date.now() < until) {
  runs += 1;
  const plant = plantOf('steady-1', (j) => { if (R() < 0.2) j.core.doppler = 0; if (R() < 0.2) j.core.moderator = 0; if (R() < 0.2) j.core.decayHeat = false; j.start.autoScram = false; });
  let state = initialState(plant);
  const [log, trail] = [[], []];
  let operated = 0;
  const go = (ticks) => {
    for (let i = 0; i < ticks && !rangeEnd(plant, state); i += 1) {
      const next = advanceTick(plant, state);
      if (typeof next === 'string') return;
      ({ state } = next);
      if (state.tick % 20 !== 0) continue;
      const r = inspect(plant, state);
      trail.push([state.tick, r.power / 3e7, Math.abs(r.reactivity.total * 1e5), Math.max(...Object.values(stores(r)).map(Math.abs)) / 1e6]);
    }
  };
  for (let k = pick([1, 1, 2, 3]); k > 0; k -= 1) {
    const change = R() < 0.6 ? pick([{ rod: 0.2 + Math.round((R() - 0.5) * 6) / 200 }, { load: 1 - Math.round(R() * 6) / 100 }, { pumpSpeed: Math.round(96 + R() * 8) / 100 }]) : pick([{ rod: Math.round(20 + R() * 40) / 200 }, { load: Math.round(30 + R() * 70) / 100 }, { pumpSpeed: Math.round(60 + R() * 45) / 100 }]);
    const made = withControls(state, change);
    if (made.kind === 'changed') { ({ state } = made); operated = state.tick; log.push(`${state.tick / 200} 秒 ${JSON.stringify(change)}`); }
    go(k > 1 ? pick([1, 10, 60]) * 200 : 72_000);
  }
  RULES.forEach(([rho, heat, hold], i) => {
    let kept = 0;
    for (let j = 1; j + 600 < trail.length; j += 1) {
      const [tick, power, r, h] = trail[j];
      kept = tick > operated && r < rho && h < heat && Math.round(power * 10) === Math.round(trail[j - 1][1] * 10) ? kept + 1 : 0;
      if (kept === 0 || kept < hold * 10) continue;
      const moved = Math.max(...[100, 200, 300, 400, 500, 600].map((k) => Math.abs(trail[j + k][1] - power)));
      result[i].points += 1;
      if (moved >= 0.05) result[i].over += 1;
      if (moved > result[i].worst) Object.assign(result[i], { worst: moved, where: `${tick / 200} 秒（${log.join('、')}）` });
    }
  });
}
RULES.forEach(([rho, heat, hold], i) => console.log(`${rho} pcm・${heat} MW・${hold} 秒: ${runs} 件、当てはまる ${result[i].points}、0.05% 以上動く ${result[i].over}、最大 ${result[i].worst.toFixed(4)}% ${result[i].where}`));
