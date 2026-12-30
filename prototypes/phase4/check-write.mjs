// 小さい値の書き方（設計書 8.8、付録 G.12）。境の両側で、書いた数が下がらないこと、単位の繰り上げ忘れが無いこと、書いた字を読み戻すと、比べる数と同じになることを調べる
import { duration, heat, share, times } from './write.mjs';
const RANGES = { 割合: [share, 1e-12, 2000], 熱出力: [heat, 0.5, 5e11], 倍率: [times, 0.01, 3e11], 'times (en)': [(v) => times(v, true), 0.01, 3e11], 時間: [duration, 0.1, 86400] };
const UNITS = [[' MWt', 1e6], [' kW', 1e3], [' W', 1], [' 億倍', 1e8], [' 万倍', 1e4], [' 倍', 1], [' billion times', 1e9], [' million times', 1e6], [' times', 1], ['%', 1]];
const UP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
/** 書いた字を、数に戻す（時間は除く） */
const readBack = (text) => {
  const [unit, size] = UNITS.find(([end]) => text.endsWith(end));
  const [digits, power] = text.slice(0, -unit.length).replaceAll(',', '').split('×10');
  return Number(digits) * size * 10 ** (power === undefined ? 0 : Number(power.replace('⁻', '-').replace(/[⁰¹²³⁴-⁹]/g, (c) => UP.indexOf(c))));
};
for (const [name, [write, low, high]] of Object.entries(RANGES)) {
  let apart = 0;
  let [before, bad, wide] = [[null, -Infinity], [], 0];
  for (let i = 0, count = 400000; i <= count; i += 1) {
    const value = low * (high / low) ** (i / count);
    const here = write(value);
    if (here[1] < before[1]) bad.push(`${before[0]} → ${here[0]}`);
    if (/^(1,?000 kW|1,?000 W|60 秒|60 分|\d+ 分 60 秒|10,?000 倍|NaN|Infinity)/.test(here[0])) bad.push(here[0]);
    if (!(name === '時間' && value < 1)) wide = Math.max(wide, Math.abs(here[1] / (name === '割合' ? value * 100 : value) - 1));
    // 4 桁に丸めた値も見る。5 で終わる、丸めの境の値が多く入る
    if (name !== '時間') for (const [text, number] of [here, write(Number(value.toPrecision(4)))]) if (Math.abs(readBack(text) / number - 1) > 1e-9) apart += 1;
    before = here;
  }
  console.log(`${name}: 下がった・繰り上げ忘れ ${bad.length} 件 ${bad.slice(0, 3).join('、')}  丸めの差の最大 ${(wide * 100).toFixed(1)}%${name === '時間' ? '' : `  字と、比べる数の違い ${apart} 件`}`);
}
console.log('0:', share(0)[0], heat(0)[0]);
const show = (write, values) => values.map((value) => write(value)[0]).join('、');
console.log('割合:', show(share, [7.748e-10, 9.94e-7, 9.96e-7, 5.97e-5, 9.949e-4, 9.999e-4, 1.983e-3, 9.94e-3, 9.96e-3, 0.0216, 0.41, 138]));
console.log('熱出力:', show(heat, [2.324, 999.4, 999.6, 179000, 999600, 1.434e6, 65e6, 99.96e6, 3e9]));
console.log('倍率:', show(times, [1, 1.9032, 179.12, 999.6, 1594, 9994, 9996, 79804, 2.837e7, 9.996e7, 1.31e8, 1.781e11]));
console.log('times:', show((v) => times(v, true), [1.9032, 1594, 79804, 999600, 2.837e7, 1.781e11]));
console.log('時間:', show(duration, [0.39, 1.2, 59.4, 59.6, 358.6, 3599.4, 3599.6, 14096, 86399]));
