// 小さい値の書き方（設計書 8.8、付録 G.12）。境の両側で、書いた数が下がらないこと、単位の繰り上げ忘れが無いことを調べる
import { duration, heat, share, times } from './write.mjs';
const RANGES = { 割合: [share, 1e-12, 2000], 熱出力: [heat, 0.5, 5e11], 倍率: [times, 0.01, 3e11], 'times (en)': [(v) => times(v, true), 0.01, 3e11], 時間: [duration, 0.1, 86400] };
for (const [name, [write, low, high]] of Object.entries(RANGES)) {
  let [before, bad, wide] = [[null, -Infinity], [], 0];
  for (let i = 0, count = 400000; i <= count; i += 1) {
    const value = low * (high / low) ** (i / count);
    const here = write(value);
    if (here[1] < before[1]) bad.push(`${before[0]} → ${here[0]}`);
    if (/^(1,?000 kW|1,?000 W|60 秒|60 分|\d+ 分 60 秒|10,?000 倍|NaN|Infinity)/.test(here[0])) bad.push(here[0]);
    if (!(name === '時間' && value < 1)) wide = Math.max(wide, Math.abs(here[1] / (name === '割合' ? value * 100 : value) - 1));
    before = here;
  }
  console.log(`${name}: 下がった・繰り上げ忘れ ${bad.length} 件 ${bad.slice(0, 3).join('、')}  丸めの差の最大 ${(wide * 100).toFixed(1)}%`);
}
const show = (write, values) => values.map((value) => write(value)[0]).join('、');
console.log('割合:', show(share, [7.748e-10, 9.94e-7, 9.96e-7, 5.97e-5, 9.949e-4, 9.999e-4, 1.983e-3, 9.94e-3, 9.96e-3, 0.0216, 0.41, 138]));
console.log('熱出力:', show(heat, [2.324, 999.4, 999.6, 179000, 999600, 1.434e6, 65e6, 99.96e6, 3e9]));
console.log('倍率:', show(times, [1, 1.9032, 179.12, 999.6, 1594, 9994, 9996, 79804, 2.837e7, 9.996e7, 1.31e8, 1.781e11]));
console.log('times:', show((v) => times(v, true), [1.9032, 1594, 79804, 999600, 2.837e7, 1.781e11]));
console.log('時間:', show(duration, [0.39, 1.2, 59.4, 59.6, 358.6, 3599.4, 3599.6, 14096, 86399]));
