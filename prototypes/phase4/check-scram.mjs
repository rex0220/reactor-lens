// スクラムの後（設計書 8.4、付録 G.6）。臨界に戻らないか、反応度の最大を見る
import { balanced, build, pcm, rho, run } from './model.mjs';
const cases = {
  '始めから': [{}, [[10, { scram: true }]]],
  '50% の途中': [{}, [[10, { rod: 0.5 }], [60, { scram: true }]]],
  '2.2% で': [{}, [[10, { rod: 0.42 }], [3600, { scram: true }]]],
  '10% で': [{}, [[10, { rod: 0.41 }], [1200, { load: 0.1 }], [3000, { scram: true }]]],
  '全部抜いて 25%': [{}, [[10, { rod: 0 }]]],
  '全部抜いて 25%・係数がいちばん強い': [{ changes: [['core.doppler', -5], ['core.moderator', -40]] }, [[10, { rod: 0 }]]],
  '10% で・係数がいちばん強い・ポンプ 切': [{ changes: [['core.doppler', -5], ['core.moderator', -40]] }, [[10, { rod: 0.36 }], [1200, { load: 0.1 }], [3000, { scram: true }], [3001, { pump: false }]]],
  '冷やした後・係数がいちばん強い': [{ auto: false, changes: [['core.doppler', -5], ['core.moderator', -40]] }, [[0, { load: 0.1 }], [65, { scram: true }]]],
  '冷やした後・標準': [{}, [[0, { load: 0.1 }], [60, { scram: true }]]],
};
for (const [name, [options, ops]] of Object.entries(cases)) {
  const made = build(options);
  const { plant } = made;
  let [top, why, at] = [-Infinity, null, null];
  const { state } = run(made, ops, 10800, (now) => {
    if (!now.scram) return null;
    why ??= now.scram.reason;
    at ??= now.scram.tick;
    if ((now.tick - at) / 200 > 2.5) top = Math.max(top, rho(plant, now));
    return null;
  }, true);
  const last = rho(plant, state);
  console.log(`${name}: ${why} ${(at / 200).toFixed(1)} 秒  反応度の最大 ${pcm(top).toFixed(1)}  終わり ${pcm(last).toFixed(0)} pcm、核分裂 ${(state.neutron * 100).toPrecision(3)}%（釣り合う量 ${(balanced(plant, last) * 100).toPrecision(3)}%）`);
}
