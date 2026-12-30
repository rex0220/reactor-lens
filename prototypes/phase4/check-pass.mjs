// 棒を深く入れて減っている途中に、また抜いたとき（設計書の付録 G.3 の「通り過ぎる途中」）。「落ち着いた」の後の 10 分の動き
// 使い方: … check-pass.mjs 組 組の数
import { advanceTick, applyChange, build, goalOf, isHeld, isSettled, run } from './model.mjs';
const [part, of] = process.argv.slice(2).map(Number);
const made = build();
const { plant, state: still } = made;
const CASES = [];
// 熱が出た後か、臨界の手前で落ち着いた後に、low まで入れ、wait 秒たってから back へ抜く
for (const from of [0.42, 0.4]) for (const low of [1, 0.7, 0.55, 0.5]) for (const wait of [100, 200, 300, 400, 500, 600, 700, 800, 1000, 1200]) for (const back of [0.6, 0.5, 0.48, 0.46, 0.45, 0.44, 0.43]) if (back < low) CASES.push([from, low, wait, back]);
for (const from of [0.44, 0.43]) for (const low of [1, 0.7, 0.5]) for (const wait of [20, 40, 80, 120, 200, 300]) for (const back of [0.6, 0.5, 0.46, 0.45]) if (back < low) CASES.push([from, low, wait, back]);
const RULES = { 設計: isSettled, 'この先に通る量も見る': (plant, state) => isSettled(plant, state) && isHeld(plant, state) };
const worst = Object.fromEntries(Object.keys(RULES).map((name) => [name, { move: 0, over: 0, told: 0, how: '' }]));
const cache = {};
for (const [from, low, wait, back] of CASES.filter((_, i) => i % of === part)) {
  cache[from] ??= run(made, [[10, { rod: from }]], 1500).state;
  let state = applyChange(run({ plant, state: applyChange(cache[from], { rod: low }) }, [], 1500 + wait).state, { rod: back });
  const at = state.tick;
  const first = {};
  const moves = {};
  while (state.tick < at + 1300 * 200) {
    state = advanceTick(plant, state).state;
    for (const [name, rule] of Object.entries(RULES)) {
      if (!first[name] && rule(plant, state)) first[name] = state;
      if (first[name] && state.tick - first[name].tick <= 600 * 200) moves[name] = Math.max(moves[name] ?? 0, Math.abs(state.neutron / first[name].neutron - 1));
    }
  }
  for (const [name, move] of Object.entries(moves)) {
    const here = worst[name];
    here.told += 1;
    if (move > 0.011) here.over += 1;
    if (move > here.move) Object.assign(here, { move, how: `${from * 100}% → ${low * 100}% → ${wait} 秒後に ${back * 100}%。着いた後も含めて ${((first[name].tick - at) / 200).toFixed(0)} 秒後、釣り合う量との差 ${((first[name].neutron / goalOf(plant, first[name]) - 1) * 100).toFixed(2)}%` });
  }
}
if (part === 0) for (const rods of [[0.6, 0.54, 0.5], [0.46, 0.44, 0.435, 0.43], [0.45, 0.5, 0.6, 1]]) {
  let state = run({ plant, state: still }, [], 10).state;
  const told = rods.map((rod) => {
    state = applyChange(state, { rod });
    let arrived = null;
    const first = {};
    while (Object.keys(first).length < 2) {
      state = advanceTick(plant, state).state;
      if (state.rod !== rod) continue;
      arrived ??= state.tick;
      for (const [name, rule] of Object.entries(RULES)) if (rule(plant, state)) first[name] ??= (state.tick - arrived) / 200;
    }
    return `${rod * 100}% ${Object.values(first).map((v) => v.toFixed(1)).join('・')} 秒`;
  });
  console.log('ふつうに動かしたとき、落ち着くまで（設計・この先も見る）:', told.join('  '));
}
for (const [name, { move, over, told, how }] of Object.entries(worst)) console.log(`${name}\t${(move * 100).toFixed(2)}%\t1.1% より動く ${over} / ${told} 組\t${how}`);
