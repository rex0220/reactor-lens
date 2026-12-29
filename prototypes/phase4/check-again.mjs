// 熱が出た後に、反応度が 0 を上へまたぐときの、いちばん小さい出力（設計書 8.5、付録 G.2）。棒が動いていないときだけを数える
// 使い方: … check-again.mjs 組 組の数
import { build, pcm, rho, run } from './model.mjs';
const [part, parts] = process.argv.slice(2).map(Number);
const CASES = {
  '42 → 42.5': [[10, { rod: 0.42 }], [3600, { rod: 0.425 }]],
  '41 → 42.5': [[10, { rod: 0.41 }], [3600, { rod: 0.425 }]],
  '40 → 42.5': [[10, { rod: 0.4 }], [1800, { rod: 0.425 }]],
  '42.5、負荷 1% を 1 時間': [[10, { rod: 0.425 }], [600, { load: 0.01 }], [4200, { load: 0 }]],
  '42 → 42.5、負荷 5% を 1 時間': [[10, { rod: 0.42 }], [3600, { rod: 0.425, load: 0.05 }], [7200, { load: 0 }]],
  '42 → 42.5、負荷 10% を 1 時間': [[10, { rod: 0.42 }], [3600, { rod: 0.425, load: 0.1 }], [7200, { load: 0 }]],
  '42 → 42.5、負荷 10% を 5 分': [[10, { rod: 0.42 }], [3600, { rod: 0.425, load: 0.1 }], [3900, { load: 0 }]],
  '42.5 で負荷 2%・ポンプ 50%': [[10, { rod: 0.42 }], [3600, { rod: 0.425, load: 0.02 }], [7200, { load: 0, pumpSpeed: 0.5 }]],
  '42 → 42.5、ポンプ 切・入': [[10, { rod: 0.42 }], [3600, { rod: 0.425 }], [7200, { pump: false, autoScram: false }], [7800, { pump: true }]],
  '42 で負荷 10% を 5 分': [[10, { rod: 0.42 }], [3600, { load: 0.1 }], [3900, { load: 0 }]],
};
let index = 0;
for (const [name, ops] of Object.entries(CASES)) {
  if (index++ % parts !== part) continue;
  const made = build();
  const { plant } = made;
  const last = ops.at(-1)[0];
  const up = [];
  let low = Infinity;
  const { why, state } = run(made, ops, last + 28800, (now, before) => {
    if (now.tick < 1000 * 200) return;
    if (now.tick > last * 200) low = Math.min(low, now.neutron);
    if (now.rod === before.rod && rho(plant, before) < 0 && rho(plant, now) >= 0) up.push(`${(now.tick / 200).toFixed(0)} 秒 ${(now.neutron * 100).toPrecision(2)}%`);
  });
  console.log(`${name}: 上へ ${up.slice(0, 5).join('、') || 'なし'}（${up.length} 回）  最後の操作の後の最小 ${(low * 100).toPrecision(2)}%  8 時間後 ${(state.neutron * 100).toPrecision(3)}% ${pcm(rho(plant, state)).toFixed(3)} pcm  ${why ?? ''}`);
}
