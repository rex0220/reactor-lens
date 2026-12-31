// 設計レビュー（付録 B.24）で見つかった場合の再現。使い方: … check-cases.mjs
import { advanceTick, applyChange, build, celsius, currentReactivity, goalOf, HOUR, initialState, run, signalOf } from './model.mjs';
const f = (value, digits = 3) => `${value > 0 ? '+' : ''}${value.toFixed(digits)}`;
const line = (plant, state) => { const { error, lead, total } = signalOf(plant, state); return `核分裂の出力 ${(state.neutron * 100).toFixed(2)}%、負荷 ${(state.load * 100).toFixed(2)}%、食い違い ${f((state.neutron - state.load) * 100)}（ならした ${f(state.rodControl.usual * 100)}）、差 ${f(error)}、食い違いの分 ${f(lead)}、合計 ${f(total)} ℃、向き ${state.rodControl.way}`; };
{ // 5A-03: 出力が負荷より大きいのに、食い違いの分で抜く
  const plant = build({ changes: [['core.doppler', 0], ['core.moderator', 0]] });
  const { state } = run(plant, [[10, { load: 0.7 }], [20, { load: 0.99 }]], 22, () => {}, initialState(plant, false));
  console.log('5A-03 入れた時', line(plant, applyChange(state, { rod: null })));
  console.log('      次の刻み', line(plant, advanceTick(plant, applyChange(state, { rod: null })).state));
}
{ // 5A-04: 棒が動いている途中で、手動でスクラムする。時間は進めない
  const plant = build();
  const { state } = run(plant, [[10, { load: 0.9 }]], 12);
  const now = applyChange(state, { scram: true });
  console.log('5A-04', state.rodControl, '→', now.rodControl, '時刻', state.tick === now.tick);
}
{ // 5A-05: 端に着いた時刻が、刻みの外に出ない
  const plant = build();
  console.log('5A-05', JSON.stringify(advanceTick(plant, { ...initialState(plant), water: 582.8399999999999, rod: 0.9999966545492861 }).events));
}
{ // 5B-12: 入れきってから、抜ききる
  const plant = build({ night: true, tps: 10 });
  const { events } = run(plant, [[0, { load: 0.5, boron: 1 }], [8 * HOUR, { boron: 2000 }]], 16 * HOUR);
  console.log('5B-12', events.map(({ kind, end = '', reason = '', at }) => `${kind} ${end}${reason} ${(at / HOUR).toFixed(2)} 時間`).join('、'));
}
{ // 5B-07: 定格のままホウ素を 1 ppm へ薄めて、入れきった後
  const plant = build({ night: true, tps: 10 });
  const { events, state } = run(plant, [[0, { boron: 1 }]], 9 * HOUR);
  const { rods, doppler, moderator, boron } = currentReactivity(plant, state);
  console.log('5B-07', events.map(({ kind, end, at }) => `${kind} ${end} ${(at / HOUR).toFixed(2)} 時間`).join('、'), `9 時間後の水 ${celsius(state.water).toFixed(1)}（目標 ${celsius(goalOf(plant, state.load)).toFixed(1)}）℃、棒 ${f(rods * 1e5, 0)}、ドップラー ${f(doppler * 1e5, 0)}、減速材 ${f(moderator * 1e5, 0)}、ホウ素 ${f(boron * 1e5, 0)} pcm`);
}
