// スクラムの効き目（PHY-23、付録 F.5）。係数の範囲の端と、始めの出力・棒の位置を変えて、2 時間、止まり続けるか
import { plantOf, run, set, partsOf, scram } from './model.mjs';
const HARD = { void: -150, doppler: -5 };
for (const rodWorth of [6000, 8000, 10000]) for (const change of [{}, HARD, { ...HARD, decay: false }, { ...HARD, start: 0.1 }, { void: 100, doppler: -5 }]) for (const flow of [1, 1.02]) {
  if (flow !== 1 && change !== HARD) continue;
  const plant = plantOf({ rodWorth, ...change }, 100); let top = -9, at = 0, low = 99, last = null, min = 9;
  const r = run(plant, [[1, set({ flow })], [5, scram]], 7200, 0, (s) => { if (s.scram && s.tick > s.scram.tick + 600) { const t = partsOf(plant, s).total; if (t > top) [top, at] = [t, s.tick / 100]; min = Math.min(min, s.void); } low = Math.min(low, s.pressure / 1e6); last = s; });
  console.log(rodWorth, JSON.stringify(change), '流量', flow, `反応度の最大 ${(top * 1e5).toFixed(0)} pcm（${at.toFixed(0)} 秒）出力 ${last.neutron.toExponential(1)} 圧力の最低 ${low.toFixed(3)} 泡の最小 ${(min * 100).toFixed(3)}%`, JSON.stringify(r.events));
}
