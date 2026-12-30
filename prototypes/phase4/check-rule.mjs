// 「落ち着いた」の条件（設計書 8.4、付録 G.3・B.19 の 4A-01）。でたらめな操作で、「落ち着いた」の後の 10 分の、いちばん大きな動きを見る
// 使い方: … check-rule.mjs 種 秒数
import { advanceTick, applyChange, build, drift, goalOf, heatOf, isHeld, isNearGoal, isSettled, pcm, randomOf, rho } from './model.mjs';
const [seed, seconds] = process.argv.slice(2).map(Number);
const R = randomOf(seed * 7919);
const pick = (list) => list[Math.floor(R() * list.length)];
const until = Date.now() + seconds * 1000;
/** 釣り合う量が動く速さだけを見る案。10 分で 1% より動く勢いなら、落ち着いていない */
const isSlow = (plant, state, next) => {
  const [from, to] = [goalOf(plant, state), goalOf(plant, next)];
  return state.load === state.controls.load && from !== null && to !== null && Math.abs(Math.log(to / from)) * 200 * 600 < 0.01;
};
/** 4A・4B のレビューの後の案。負荷が着いていて、どの熱の差も 0.5 MW より小さい */
const isEven = (plant, state) => state.load === state.controls.load && heatOf(plant, state).stores.every((store) => Math.abs(store) < 0.5e6);
const RULES = { '1% 以内だけ': () => true, '動く速さだけ': isSlow, '熱の差だけ（0.62 の案）': isEven, '10 分で 1% も足す': (plant, state) => isEven(plant, state) && drift(plant, state) < 0.01, '10 分で 0.5% も足す': (plant, state) => isEven(plant, state) && drift(plant, state) < 0.005, '10 分で 0.1% も足す（設計）': isSettled, '設計と、この先に通る量': (plant, state) => isSettled(plant, state) && isHeld(plant, state) };
const worst = Object.fromEntries(Object.keys(RULES).map((name) => [name, { move: 0, points: 0, how: '' }]));
let [runs, hours] = [0, 0];
while (Date.now() < until) {
  const [doppler, moderator] = pick([[-2.5, -20], [-5, -40], [0, 0], [-1, -10], [-5, 0], [0, -40]]);
  const { plant, state: first } = build({ auto: R() < 0.7, changes: [['core.doppler', doppler], ['core.moderator', moderator], ['core.decayHeat', R() < 0.7]] });
  let state = first;
  const told = [];
  runs += 1;
  run: for (let n = 0; n < 10 && state.scram === null; n += 1) {
    const change = pick([{ rod: pick([1, 0.9, 0.7, 0.6, 0.55, 0.5, 0.47, 0.45, 0.445, 0.44, 0.437, 0.435, 0.432, 0.43, 0.428]) }, { rod: pick([0.5, 0.46, 0.44, 0.43]) }, { rod: pick([0.42, 0.41, 0.4]) }, { load: pick([0, 0.0001, 0.0002, 0.0005, 0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1]) }, { load: 0 }, { load: 0 }, { pump: !state.controls.pump }, { pumpSpeed: pick([0.5, 0.8, 1]) }]);
    state = applyChange(state, change);
    told.push(`${(state.tick / 200).toFixed(0)} 秒 ${JSON.stringify(change)}`);
    const from = state.tick;
    let open = []; // 「落ち着いた」と見た点。操作をしたら、数え直す
    for (const end = from + pick([60, 200, 600, 1200, 2400, 3600]) * 200; state.tick < end; ) {
      const next = advanceTick(plant, state);
      if (typeof next === 'string') break run;
      if ((state.tick - from) % 200 === 0) {
        open = open.filter(({ tick }) => state.tick - tick <= 600 * 200);
        for (const { name, tick, neutron, reactivity } of open) {
          const move = Math.abs(state.neutron / neutron - 1);
          if (move > worst[name].move) Object.assign(worst[name], { move, how: `係数 ${doppler}・${moderator}、${told.join('、')} の ${(tick / 200).toFixed(0)} 秒（${reactivity.toFixed(1)} pcm）` });
        }
        if (isNearGoal(plant, state)) for (const [name, rule] of Object.entries(RULES)) {
          if (!rule(plant, state, next.state)) continue;
          worst[name].points += 1;
          if (state.tick === from || (state.tick / 200) % 20 < 1) open.push({ name, tick: state.tick, neutron: state.neutron, reactivity: pcm(rho(plant, state)) });
        }
      }
      state = next.state;
      if (next.events.some(({ kind }) => kind === 'range-end' || kind === 'scram')) break run;
    }
  }
  hours += state.tick / 720000;
}
console.log(`種 ${seed}: ${runs} 件、${hours.toFixed(0)} 時間`);
for (const [name, { move, points, how }] of Object.entries(worst)) console.log(`  ${name}: 10 分の動き 最大 ${(move * 100).toFixed(2)}%（${points} 点）  ${how}`);
