// 自動の調整を切って、また入れたとき（付録 H.1）。負荷 90% を手動で 30 分待ってから入れる場合と、動いている途中で切って入れる場合
import { applyChange, build, celsius, eventText, goalOf, initialState, run } from './model.mjs';
const plant = build();
const show = (name, ops, seconds, from) => {
  let [low, at, cold, hot, turns, last, lowRod, highRod] = [9, 0, 999, 0, 0, 0, 1, 0];
  const { state, events } = run(plant, ops, seconds, (now) => {
    if (now.tick < from * 200) return;
    if (now.neutron < low) [low, at] = [now.neutron, now.tick / 200];
    cold = Math.min(cold, now.water); hot = Math.max(hot, now.water); lowRod = Math.min(lowRod, now.rod); highRod = Math.max(highRod, now.rod);
    const { way } = now.rodControl;
    if (way !== 0 && way !== last) { if (last !== 0) turns += 1; last = way; }
  });
  console.log(`${name}: 核分裂の底 ${(low * 100).toFixed(2)}%@${at.toFixed(0)}、水 ${celsius(cold).toFixed(2)}〜${celsius(hot).toFixed(2)}、終わり ${celsius(state.water).toFixed(2)}（目標 ${celsius(goalOf(plant, state.load)).toFixed(2)}）、棒 ${(lowRod * 100).toFixed(2)}〜${(highRod * 100).toFixed(2)} 終わり ${(state.rod * 100).toFixed(2)}、向き ${turns}`, events.map(eventText).join(' '));
};
show('手動で下げ、30 分後に入れる', [[0, { rod: 0.2 }], [10, { load: 0.9 }], [1800, { rod: null }]], 5400, 1800);
const at15 = run(plant, [[10, { load: 0.9 }]], 15).state;
console.log('15 秒の棒と、向き', at15.rod, at15.rodControl);
show('15 秒に切り、60 秒に入れる', [[10, { load: 0.9 }], [15, { rod: at15.rod }], [60, { rod: null }]], 3600, 15);
show('負荷を 100% に戻す', [[10, { load: 0.9 }], [1800, { load: 1 }]], 5400, 1800);
