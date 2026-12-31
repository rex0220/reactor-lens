// 0.1 秒の刻みで、合否に使う値が変わらないか（TST-22、付録 H.2）。標準の値を、0.1 秒と 5 ミリ秒で比べる
import { build, goalOf, heatFlows, HOUR, nightOps, run } from './model.mjs';
for (const boron of [null, 740]) for (const tps of [10, 200]) {
  const plant = build({ night: true, tps });
  let [drop, lackMost, lackFor, evening, bottom] = [0, 0, 0, 0, 1];
  const { state, events } = run(plant, nightOps({ boron }), 12 * HOUR, (now) => {
    const at = now.tick / tps;
    if (at === 8 * HOUR) evening = now.rod;
    bottom = Math.min(bottom, now.rod);
    if (at <= 8 * HOUR) return;
    drop = Math.min(drop, now.water - goalOf(plant, now.load));
    const lack = now.load - heatFlows(plant, now, now.load).turbine / plant.rated.power;
    if (lack > 1e-9) { lackFor += 1 / tps; lackMost = Math.max(lackMost, lack); }
  });
  console.log(boron, `1 秒に ${tps}`, events.map(({ kind, at }) => `${kind}@${at.toFixed(2)}`).join(' '), `8 時間の棒 ${(evening * 100).toFixed(3)} 棒の底 ${(bottom * 100).toFixed(3)} 差の底 ${drop.toFixed(3)} 足りない ${(lackFor / 60).toFixed(2)} 分・${(lackMost * 100).toFixed(3)} 12 時間の棒 ${(state.rod * 100).toFixed(3)} 差 ${(state.water - goalOf(plant, state.load)).toFixed(3)}`);
}
