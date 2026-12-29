// 10 倍になるまでの時間の求め方（設計書 8.4、付録 G.4）。1 刻み先まで進めた値と、1 秒間の増え方、逆時間方程式
import { build, growth, inhour, pcm, rho, run, tenfold } from './model.mjs';
const made = build();
const { plant } = made;
for (const goal of [42.33, 42, 41.4, 40.2, 38]) {
  const { state } = run(made, [[10, { rod: goal / 100 }]], 7200, (now) => (now.neutron > 1e-5 ? '出力 0.001%' : null));
  let later = state;
  later = run({ plant, state }, [], state.tick / 200 + 1).state;
  const second = Math.log(later.neutron / state.neutron);
  const value = rho(plant, state);
  console.log(`棒 ${goal}% ${pcm(value).toFixed(2)} pcm  1 刻み ${tenfold(growth(plant, state)).toFixed(3)} 秒  1 秒間 ${tenfold(second).toFixed(3)}  式 ${tenfold(inhour(plant, value)).toFixed(3)}  始めの何倍か ${(state.neutron / made.power).toExponential(2)}`);
}
// 臨界の手前で落ち着いた後の、丸めの揺れ
for (const goal of [100, 60, 43]) {
  let [low, high] = [Infinity, -Infinity];
  run(made, goal === 100 ? [] : [[10, { rod: goal / 100 }]], 7200, (now) => {
    if (now.tick < 6000 * 200 || now.tick % 97 !== 0) return null;
    const rate = growth(plant, now);
    low = Math.min(low, rate);
    high = Math.max(high, rate);
    return null;
  });
  console.log(`棒 ${goal}% 100 分から後の増える速さ ${low.toExponential(2)}〜${high.toExponential(2)} /秒（10 倍になるまで ${(tenfold(high) / 3600).toExponential(2)} 時間）`);
}
