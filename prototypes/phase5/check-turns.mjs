// 係数がどちらも 0 のとき、棒が向きを変える回数と、揺れの幅。刻みを変えて比べる。使い方: … check-turns.mjs 1 秒の刻みの数 [時間]
import { build, celsius, DROP, HOUR, run } from './model.mjs';
const [tps, hours = 1] = process.argv.slice(2).map(Number);
const plant = build({ tps, changes: [['core.doppler', 0], ['core.moderator', 0]] });
let last = 0;
const turns = [];
let [low, high, cold, hot] = [9, 0, 999, 0];
run(plant, DROP, hours * HOUR, (now) => {
  const { way } = now.rodControl;
  if (way !== 0 && way !== last) { if (last !== 0) turns.push(now.tick / tps); last = way; }
  if (now.tick / tps > 600) { low = Math.min(low, now.neutron); high = Math.max(high, now.neutron); cold = Math.min(cold, now.water); hot = Math.max(hot, now.water); }
});
console.log(`1 秒に ${tps}: 1 時間ごとの回数 ${Array.from({ length: hours }, (_, i) => turns.filter((at) => at > i * HOUR && at <= (i + 1) * HOUR).length).join(' ')}、10 分後から 核分裂 ${(low * 100).toFixed(1)}〜${(high * 100).toFixed(1)}% 水 ${celsius(cold).toFixed(1)}〜${celsius(hot).toFixed(1)}`);
