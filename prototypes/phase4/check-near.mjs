// 「落ち着いた」の条件を、臨界の近くと小さい負荷の 168 組で見る（設計書 8.4、付録 G.3・B.20 の 4RA-01）
// 使い方: … check-near.mjs 組 組の数
import { advanceTick, applyChange, build, drift, heatOf, isNearGoal, pcm, rho, run } from './model.mjs';
const [part, of] = process.argv.slice(2).map(Number);
const isEven = (plant, state) => isNearGoal(plant, state) && state.load === state.controls.load && heatOf(plant, state).stores.every((store) => Math.abs(store) < 0.5e6);
const LIMITS = { '熱の差だけ（0.62 の案）': Infinity, '10 分で 1% も足す': 0.01, '10 分で 0.5% も足す': 0.005, '10 分で 0.1% も足す（設計）': 0.001 };
const worst = Object.fromEntries(Object.keys(LIMITS).map((name) => [name, [0, '']]));
const CASES = [[-2.5, -20], [-5, -40], [-1, -10]].flatMap(([doppler, moderator]) =>
  [0.5, 0.47, 0.45, 0.44, 0.435, 0.432, 0.43, 0.428].flatMap((rod) => [[0.0001, 0], [0.0002, 0], [0.001, 0], [0.005, 0], [0.01, 0], [0.01, 200], [0.002, 400]].map(([load, seconds]) => ({ doppler, moderator, rod, load, seconds }))));
for (const { doppler, moderator, rod, load, seconds } of CASES.filter((_, i) => i % of === part)) {
  const made = build({ changes: [['core.doppler', doppler], ['core.moderator', moderator]] });
  const { plant } = made;
  let state = run(made, [[10, { rod }]], rod < 0.436 ? 2400 : 1200).state;
  const from = state.tick;
  state = applyChange(state, { load });
  let open = [];
  while (state.tick < from + 2400 * 200) {
    if (seconds > 0 && state.tick === from + seconds * 200) [state, open] = [applyChange(state, { load: 0 }), []];
    const next = advanceTick(plant, state);
    if (typeof next === 'string' || next.events.some(({ kind }) => kind === 'range-end' || kind === 'scram')) break;
    if (state.tick % 2000 === 0) {
      open = open.filter(({ tick }) => state.tick - tick <= 600 * 200);
      for (const { name, tick, neutron, reactivity } of open) {
        const move = Math.abs(state.neutron / neutron - 1);
        if (move > worst[name][0]) worst[name] = [move, `係数 ${doppler}・${moderator}、棒 ${rod * 100}%、負荷 ${load * 100}%${seconds ? ` を ${seconds} 秒` : ''} の ${(tick - from) / 200} 秒後（${reactivity.toFixed(1)} pcm）`];
      }
      if (state.tick % 12000 === 0 && isEven(plant, state)) for (const [name, limit] of Object.entries(LIMITS)) if (drift(plant, state) < limit) open.push({ name, tick: state.tick, neutron: state.neutron, reactivity: pcm(rho(plant, state)) });
    }
    state = next.state;
  }
}
for (const [name, [move, how]] of Object.entries(worst)) console.log(`${name}\t${(move * 100).toFixed(2)}%\t${how}`);
