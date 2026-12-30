// 係数を変えて、臨界のすぐ先（棒 42.5%）で 8 時間置き、負荷 1% をかける（設計書 8.5、付録 G.2・B.19 の 4A-02）
// 使い方: … check-weak.mjs ドップラー 減速材
import { build, pcm, rho, run } from './model.mjs';
const [doppler, moderator] = process.argv.slice(2).map(Number);
const { plant, state: first } = build({ changes: [['core.doppler', doppler], ['core.moderator', moderator]] });
let top = 0;
const up = [];
const see = (now, before) => {
  if (now.tick <= 28800 * 200) top = Math.max(top, now.neutron);
  if (rho(plant, before) < 0 && rho(plant, now) >= 0) up.push(`${(now.tick / 200).toFixed(1)} 秒 ${(now.neutron * 100).toPrecision(3)}%`);
};
const { state } = run({ plant, state: first }, [[10, { rod: 0.425 }]], 28800, see);
run({ plant, state }, [[28800, { load: 0.01 }]], 30000, see);
console.log(`係数 ${doppler}・${moderator}: 8 時間の最大 ${(top * 100).toPrecision(3)}%、8 時間後 ${(state.neutron * 100).toPrecision(3)}%（${pcm(rho(plant, state)).toFixed(2)} pcm）  反応度が 0 を上へまたいだ: ${up.join('、')}`);
