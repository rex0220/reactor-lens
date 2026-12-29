// 「臨界に届いた」の決まり（設計書 8.5、付録 G.2）。0 をまたいだ全部の時刻と、そのときの出力、棒が動いていたかを数える
import { build, pcm, rho, run } from './model.mjs';

const cases = {
  '臨界を越える・負荷 5・10%': [[10, { rod: 0.42 }], [3600, { load: 0.05 }], [5400, { load: 0.1 }]],
  '42% → 負荷 10% → 0%': [[10, { rod: 0.42 }], [3600, { load: 0.1 }], [5400, { load: 0 }]],
  '42% → 負荷 10% → 0%（5 分）': [[10, { rod: 0.42 }], [3600, { load: 0.1 }], [3900, { load: 0 }]],
  '36% まで': [[10, { rod: 0.36 }]],
  '40% → 45%（止める）→ 42%': [[10, { rod: 0.4 }], [1200, { rod: 0.45 }], [4000, { rod: 0.42 }]],
  '42% → 43% → 42%（熱が残る）': [[10, { rod: 0.42 }], [3600, { rod: 0.43 }], [4200, { rod: 0.42 }]],
  '42% → 42.5%（下げる）': [[10, { rod: 0.42 }], [3600, { rod: 0.425 }]],
  '42% → 43%（熱が残る。棒はそのまま）': [[10, { rod: 0.42 }], [3600, { rod: 0.43 }]],
  '42% で負荷 10% → 棒 43%・負荷 0': [[10, { rod: 0.42 }], [3600, { load: 0.1 }], [5400, { rod: 0.43, load: 0 }]],
  'ポンプ 切・入（熱が残る）': [[10, { rod: 0.42 }], [3600, { pump: false, autoScram: false }], [4200, { pump: true }]],
  '42.6%（ちょうど）': [[10, { rod: 0.426 }]],
  '42.5%': [[10, { rod: 0.425 }]],
};
for (const [name, ops] of Object.entries(cases)) {
  const made = build();
  const { plant } = made;
  const found = [];
  let low = 1;
  const { why, state } = run(made, ops, 9000, (now, before) => {
    if (now.tick > 3600 * 200) low = Math.min(low, now.neutron);
    const [a, b] = [rho(plant, before), rho(plant, now)];
    if (a >= 0 !== b >= 0) found.push(`${b >= 0 ? '↑' : '↓'}${(now.tick / 200).toFixed(0)} 秒 ${(now.neutron * 100).toPrecision(2)}%${before.rod === now.rod ? '' : ' 棒'}`);
  });
  console.log(`${name}: ${found.slice(0, 12).join(', ')}${found.length > 12 ? ` ほか ${found.length - 12}` : ''}  → ${why ?? '時間切れ'}  1 時間後からの最小 ${(low * 100).toPrecision(2)}%  終わり ${(state.neutron * 100).toPrecision(3)}% ${pcm(rho(plant, state)).toFixed(3)} pcm`);
}
