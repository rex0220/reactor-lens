// 起動の、小さい値の書き方（UI-26。設計書 8.8）
import { describe, expect, it } from 'vitest';
import { type Language, TEXTS } from '../src/text';
import { decade, gapText, multiple, type Placed, smallHeat, smallJoules, smallPercent, spoken, tenfoldTime, type Written } from '../src/text/format';
import { multipleText, tenfoldText } from '../src/text/startup';
import { randomNumbers } from './helpers';

const { ja, en } = TEXTS;
const LARGE = { ja: ja.startup.large, en: en.startup.large } satisfies Record<Language, unknown>;

/** 書いた字の数を、字だけから読み戻す。書き方のコードは使わない */
const UNITS: Readonly<Record<string, number>> = { '': 1, '%': 1, W: 1, kW: 1e3, MW: 1e6, MWt: 1e6, 億: 1e8, 万: 1e4, million: 1e6, billion: 1e9 };
function readBack(text: string): number {
  const [, sign, digits, exponent, unit] = /^(−?)([\d,]+(?:\.\d+)?)(?:×10(⁻?[⁰¹²³⁴⁵⁶⁷⁸⁹]+))? ?(\D*)$/.exec(text)!;
  const power = [...(exponent ?? '')].map((each) => (each === '⁻' ? '-' : '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(each))).join('');
  const times = UNITS[unit!];
  if (times === undefined) throw new Error(`知らない単位: ${text}`);
  return Number(`${sign && '-'}${digits!.replaceAll(',', '')}e${power === '' ? 0 : power}`) * times;
}
/** 2 つの数が、桁の丸めのほかは同じか */
const isSame = (one: number, other: number): boolean => Math.abs(one - other) <= Math.abs(other) * 1e-12;

/** 書き方と、計算の値からのずれの上限（割合） */
const WRITERS: readonly (readonly [name: string, write: (value: number) => Placed, least: number, most: number, off: number])[] = [
  ['割合', smallPercent, 1e-9, 200, 0.0501],
  ['熱出力', (watts) => smallHeat(watts, 'MWt'), 1e-6, 4e9, 0.00501],
  ['倍率（日本語）', (value) => multiple(value, LARGE.ja), 0.01, 1e12, 0.00501],
  ['倍率（英語）', (value) => multiple(value, LARGE.en), 0.01, 1e12, 0.00501],
];
/** `least` から `most` までの、細かく増える値と、丸めの境（4 桁の、5 で終わる値）と、そのすぐ両側。小さい順 */
function valuesBetween(least: number, most: number, seed: number): readonly number[] {
  const random = randomNumbers(seed);
  const values: number[] = [];
  for (let value = least; value < most; value *= 1 + random() * 0.004) values.push(value);
  for (let digit = Math.floor(Math.log10(least)); digit < Math.log10(most); digit += 1) for (let head = 1005; head < 10_000; head += 10) for (const near of [-1e-9, 0, 1e-9]) values.push(Number(`${head}e${digit - 3}`) * (1 + near));
  return values.filter((value) => value >= least && value <= most).sort((one, other) => one - other);
}

describe('小さい値の書き方（UI-26、設計書 8.8）', () => {
  it('割合: 1% 以上は小数 1 桁、小さければ 2 桁の数字、0.0001% より小さければ 10 の何乗を付ける。境のすぐ両側', () => {
    expect([104.66, 2.16, 1, 0.996, 0.994, 0.2, 0.006, 0.0001, 0.0000996, 0.0000994, 7.748e-8, 0].map((value) => smallPercent(value).text)).toEqual(['104.7', '2.2', '1.0', '1.0', '0.99', '0.20', '0.0060', '0.00010', '0.00010', '9.9×10⁻⁵', '7.7×10⁻⁸', '0']);
    // 名前を省く大きさの系統図では、1 桁の数字
    expect([2.16, 0.96, 0.94, 0.24, 0.0062, 7.748e-8].map((value) => smallPercent(value, 1).text)).toEqual(['2.2', '1.0', '0.9', '0.2', '0.006', '8×10⁻⁸']);
  });

  it('熱: 100 MW 以上は、いままでの字。小さければ、3 桁の数字と、MW・kW・W', () => {
    expect([3e9, 100e6, 99.96e6, 99.94e6, 64.96e6, 1e6, 999_600, 999_400, 180_000, 1005, 999.6, 999.4, 2.3245, 0.15702, 0].map((watts) => smallHeat(watts, 'MWt').text)).toEqual(['3,000 MWt', '100 MWt', '100 MWt', '99.9 MWt', '65.0 MWt', '1.00 MWt', '1.00 MWt', '999 kW', '180 kW', '1.01 kW', '1.00 kW', '999 W', '2.32 W', '0.157 W', '0 W']);
    // 丸めるのは 1 回だけ。比べる数も、書いた字と同じ
    expect(smallHeat(1005, 'MW')).toMatchObject({ text: '1.01 kW', value: 1010 });
    // 負の熱。外から来た状態の、とても小さい出力も書ける
    expect([-2.3245, -65.2e6, -3e9, 0.00125, 0.001, 0.000999, -4.94e-310].map((watts) => smallHeat(watts, 'MW').text)).toEqual(['−2.32 W', '−65.2 MW', '−3,000 MW', '0.00125 W', '0.00100 W', '9.99×10⁻⁴ W', '−4.94×10⁻³¹⁰ W']);
  });

  it('倍率: 3 桁の数字。日本語は 1 万倍と 1 億倍、英語は 100 万倍と 10 億倍で、単位を替える', () => {
    const values = [1, 1.9049, 4.44, 1590, 9994, 9996, 79_800, 999_600, 28_398_000, 99_960_000, 131_000_000, 1.2e9];
    expect(values.map((value) => ja.startup.times(multipleText(value, ja)))).toEqual(['1.00 倍', '1.90 倍', '4.44 倍', '1,590 倍', '9,990 倍', '1.00 万倍', '7.98 万倍', '100 万倍', '2,840 万倍', '1.00 億倍', '1.31 億倍', '12.0 億倍']);
    expect(values.map((value) => en.startup.times(multipleText(value, en)))).toEqual(['1.00 times', '1.90 times', '4.44 times', '1,590 times', '9,990 times', '10,000 times', '79,800 times', '1.00 million times', '28.4 million times', '100 million times', '131 million times', '1.20 billion times']);
  });

  it('10 倍までの時間: 1 秒より短ければ「1 秒未満」、1 時間より短ければ分と秒、長ければ小数 1 桁の時間。60 秒や 60 分とは書かない', () => {
    const seconds = [0.4, 0.999, 1, 40.2, 59.4, 59.6, 359.4, 3599.4, 3599.6, 14_040, 86_400];
    const written = (language: Language): string[] => seconds.map((each) => tenfoldText({ tenfold: each }, TEXTS[language])!.text);
    expect(written('ja')).toEqual(['1 秒未満', '1 秒未満', '1 秒', '40 秒', '59 秒', '1 分 0 秒', '5 分 59 秒', '59 分 59 秒', '1.0 時間', '3.9 時間', '24.0 時間']);
    expect(written('en')).toEqual(['under 1 s', 'under 1 s', '1 s', '40 s', '59 s', '1 min 0 s', '5 min 59 s', '59 min 59 s', '1.0 h', '3.9 h', '24.0 h']);
    // 出さないわけは、文で書く。計算できないときは、呼ぶ側が決める
    expect((['settled', 'falling', 'slow'] as const).map((tenfold) => tenfoldText({ tenfold }, ja))).toEqual(['ほぼ落ち着いた', '増えていない', '増え方は、ごくわずか'].map((text) => ({ kind: 'reason', text })));
    expect(tenfoldText({ tenfold: null }, ja)).toBeNull();
  });

  it.each(WRITERS)('%s: 値を細かく増やしても、書いた数が下がらない。書いた字を読み戻すと、比べる数と同じ', (_, write, least, most, off) => {
    let before: Written = { text: '', value: 0 };
    const values = valuesBetween(least, most, 5);
    expect(values.length).toBeGreaterThan(5000);
    for (const [index, value] of values.entries()) {
      const now = write(value);
      if (now.value < before.value) throw new Error(`${value} で、${before.text} から ${now.text} に下がる`);
      if (!isSame(readBack(now.text), now.value)) throw new Error(`${value}: 「${now.text}」と ${now.value}`);
      // 字だけが違う 2 つは作らない
      if (now.value === before.value && now.text !== before.text) throw new Error(`同じ数の、違う字: ${before.text} と ${now.text}`);
      if (Math.abs(now.value - value) > value * off) throw new Error(`${value} から離れすぎ: ${now.text}`);
      const minus = index % 7 === 0 ? write(-value) : { text: `−${now.text}`, value: -now.value };
      if (minus.text !== `−${now.text}` || minus.value !== -now.value) throw new Error(`負の数: ${minus.text}`);
      before = now;
    }
  });

  it('10 倍までの時間も、長くなるほど、書いた数が下がらない', () => {
    let before = 0;
    for (let seconds = 0.5; seconds < 90_000; seconds *= 1.0007) {
      const { value } = tenfoldTime(seconds, ja.time, '');
      expect(value).toBeGreaterThanOrEqual(before);
      before = value;
    }
    expect(before).toBeGreaterThan(80_000);
  });

  it('10 倍までの時間は、1 回だけ丸める。1 時間からは、0.1 時間の境のすぐ手前と先を、別の字にする', () => {
    const write = (seconds: number): readonly [string, number] => {
      const { text, value } = tenfoldTime(seconds, ja.time, '');
      return [text, Number(value.toFixed(6))];
    };
    expect([59.4, 59.6, 3599.4, 3599.6, 3779.6, 3780.1, 4139.9, 4140.1].map(write)).toEqual([['59 秒', 59], ['1 分 0 秒', 60], ['59 分 59 秒', 3599], ['1.0 時間', 3600], ['1.0 時間', 3600], ['1.1 時間', 3960], ['1.1 時間', 3960], ['1.2 時間', 4320]]);
  });

  it('前と後の差は、書いた数どうしの差を、同じ書き方で、粗いほうの桁で書く', () => {
    const gaps = (write: (value: number, n?: number) => Placed, pairs: readonly (readonly [number, number])[]): string[] => pairs.map(([from, to]) => gapText(write(from), write(to), write));
    expect(gaps(smallPercent, [[7.748e-8, 2.16], [2.16, 7.748e-8], [7.748e-8, 1.476e-7], [2.16, 2.2], [0.15, 0.24], [0, 0.006], [1.02, 0.98]])).toEqual(['+2.2', '−2.2', '+7×10⁻⁸', '±0', '+0.09', '+0.0060', '−0.02']);
    const pairs = [[1, 1.9049], [1.9049, 1], [4.44, 4.44], [1, 28_398_000], [9996, 1590]] as const;
    expect(gaps((value, n) => multiple(value, LARGE.ja, n), pairs)).toEqual(['+0.90', '−0.90', '±0', '+2,840 万', '−8,400']);
    expect(gaps((value, n) => multiple(value, LARGE.en, n), pairs)).toEqual(['+0.90', '−0.90', '±0', '+28.4 million', '−8,400']);
  });

  it('出入りした熱は、並べて書く中でいちばん大きいもので、単位と桁をそろえる。100 万 J 以上なら、いままでの字', () => {
    expect([[1.8e12, 1.8e12], [-4e5, 1.8e12], [1.5e6, 1.5e6], [999_990, 999_990], [5770, 5770], [-370, 5770], [0, 5770], [23.24, 23.24], [-0.001, 23.24]].map(([joules, largest]) => smallJoules(joules!, largest!))).toEqual(['+1,800,000 MJ', '±0 MJ', '+1.50 MJ', '+999.99 kJ', '+5.77 kJ', '−0.37 kJ', '±0.00 kJ', '+23.24 J', '±0.00 J']);
  });

  it('波形の目盛りの字は、割合と同じ境で分ける', () => {
    expect([-10, -8, -5, -4, -3, -1, 0, 1, 2, 3].map(decade)).toEqual(['10⁻¹⁰', '10⁻⁸', '10⁻⁵', '0.0001', '0.001', '0.1', '1', '10', '100', '1,000']);
    for (const exponent of [-7, -5, -4, -2, -1]) expect(decade(exponent).startsWith('10⁻')).toBe(smallPercent(10 ** exponent).text.includes('×'));
  });

  it('「10⁻⁸」は、読み上げでは「10 のマイナス 8 乗」。無ければ、字を変えない', () => {
    expect([spoken('核分裂 7.7×10⁻⁸%', ja.startup.power), spoken('10⁻¹⁰', ja.startup.power), spoken('10⁻⁸', en.startup.power)]).toEqual(['核分裂 7.7×10 のマイナス 8 乗%', '10 のマイナス 10 乗', '10 to the minus 8']);
    for (const text of ['2.2%', '10%', '1,000 pcm']) expect(spoken(text, ja.startup.power)).toBe(text);
  });
});
