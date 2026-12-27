// 解説の条件（設計書 6.9）。続いた区間に分け、「打ち消した」と「落ち着いている」が、値のとおりかを数える。使い方: … check-story.mjs 実験 1 件の長さ（秒）
import { SAMPLES } from './check-samples.mjs';
import { celsius, HOUR, inspect, partsOf, plantOf, run, slowOf } from './model.mjs';
const [kind, length] = [process.argv[2], Number(process.argv[3])];
const { boron, act, end } = SAMPLES[kind], plant = plantOf(() => {}, 10), slow = slowOf(plant, boron), { heat } = plant;
const w = (v) => Math.round(v * 10) / 10, rows = [];
let first = null, band = [9, 0], calm = 0, last = null;
run(plant, slow, [[10, act]], end, 0.1, (s) => {
  const r = inspect(plant, s), p = partsOf(plant, slow, s), power = r.power / 3e7, now = { t: s.tick / 10, power, p, water: celsius(s.water), xenon: s.xenon };
  const stores = [r.power - r.fuelToWater, r.fuelToWater - r.waterToSteam, r.waterToSteam - r.turbine - r.dump];
  // 製品と同じ、落ち着いた条件（反応度 0.1 pcm 未満、熱の差 0.5 MW 未満が 10 秒）
  calm = Math.abs(p.total) < 0.1 && stores.every((x) => Math.abs(x) < 5e5) ? calm + 0.1 : 0;
  band = [Math.min(band[0], power), Math.max(band[1], power)]; first ??= now;
  if (s.tick % (length * 10) === 0 && s.tick > 0) {
    const d = Object.fromEntries(Object.keys(p).map((k) => [k, p[k] - first.p[k]])), slowMove = d.xenon + d.boron, rate = (d.xenon / (now.t - first.t)) * HOUR;
    const isOffset = !s.scram && band[1] - band[0] < 0.2 && Math.abs(slowMove) >= 1 && [first.p.total, p.total].every((x) => Math.abs(x) < 0.1), isCalm = calm >= 10 && w(first.power) === w(power);
    // 足す条件: キセノンが 1 時間に 1 pcm も動かず、ヨウ素が核分裂の出力と 0.005 まで合い、ホウ素が目標に着いている
    const isSettled = isCalm && Math.abs(rate) < 1 && Math.abs(s.iodine - s.neutron) < 0.005 && s.boron === s.boronGoal;
    rows.push({ t: now.t, isOffset, isCalm, isSettled, rate, slowMove, others: d.rods + d.doppler + d.moderator, water: [first.water, now.water], power: [first.power, power], total: [first.p.total, p.total] });
    first = now; band = [9e9, 0];
  }
  last = now;
});
const offsets = rows.filter((r) => r.isOffset), calms = rows.filter((r) => r.isCalm), settled = rows.filter((r) => r.isSettled), max = (list) => (list.length ? list.reduce((a, b) => Math.max(a, Math.abs(b)), 0).toFixed(3) : '-');
console.log(kind, `${length} 秒ずつ ${rows.length} 区間: 打ち消した ${offsets.length}（残り 最大 ${max(offsets.map((r) => r.slowMove + r.others))} pcm、合計 最大 ${max(offsets.flatMap((r) => r.total))} pcm、向きが同じ ${offsets.filter((r) => Math.sign(r.slowMove) === Math.sign(r.others)).length}）、いまの条件で落ち着いている ${calms.length}、そのうちキセノンが 1 時間に 1 pcm 以上 ${calms.filter((r) => Math.abs(r.rate) >= 1).length}（水の動き 最大 ${max(calms.map((r) => ((r.water[1] - r.water[0]) / length) * HOUR))} ℃/時間）。条件を足すと ${settled.length}（水の動き 最大 ${max(settled.map((r) => ((r.water[1] - r.water[0]) / length) * HOUR))} ℃/時間、初めは ${settled.find((r) => r.t > 60)?.t ?? '-'} 秒）`);
if (length === 3600 && kind === 'load') for (const r of rows.slice(0, 14)) console.log(`  ${r.t / HOUR} h: ${r.isOffset ? '打ち消した' : r.isCalm ? '落ち着いている' : '-'} 出力 ${r.power.map((x) => x.toFixed(1)).join(' → ')} 水 ${r.water.map((x) => x.toFixed(1)).join(' → ')} キセノン ${r.slowMove.toFixed(1)} ほか ${r.others.toFixed(1)}`);
