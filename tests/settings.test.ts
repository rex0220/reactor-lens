import { describe, expect, it } from 'vitest';
import type { Controls } from '../src/engine/pwr-only';
import type { PwrSampleId as SampleId } from '../src/samples';
import { BUILD_RANGES, NUMBER_KEYS, plantOf, type Settings, STANDARD, standardControls } from '../src/share/experiment';
import { differenceText, longestOf, rangeOf, readNumber, settingText, TEXTS, writeNumber } from '../src/text';
import { fixed, signed, subtract } from '../src/text/format';
import { randomNumbers } from './helpers';

// 組み替える値の書き方と読み方（UI-10。設計書 5.11）

describe('数の書き方と読み方（UI-10）', () => {
  it('丸めず、指数の形にもせず、負の符号は「−」で書く', () => {
    expect([-2.5, -20, 0, -0, -0.1, -1e-7, -12.345, -1.5e-10, 40, 0.25].map(writeNumber)).toEqual(['−2.5', '−20', '0', '0', '−0.1', '−0.0000001', '−12.345', '−0.00000000015', '40', '0.25']);
  });
  it('書いた文字を読み戻すと、ビットまで同じ値になる', () => {
    const random = randomNumbers(5);
    for (const key of NUMBER_KEYS.pwr) {
      const { min } = BUILD_RANGES[key];
      const values = [min, 0, ...Array.from({ length: 500 }, () => min * random()), ...Array.from({ length: 200 }, () => min * random() ** 30), ...Array.from({ length: 200 }, () => Math.round(min * random() * 100) / 100)];
      for (const value of values) {
        expect(readNumber(key, writeNumber(value))).toBe(value + 0);
        expect(writeNumber(value).length).toBeLessThanOrEqual(longestOf(value));
      }
    }
    expect([longestOf(-2.5), longestOf(-2.123456789012345)]).toEqual([12, 18]);
  });
  it('負の符号とみなす字と、全角の数字、書きかけの小数点を読む', () => {
    for (const written of ['−2.5', '-2.5', '－2.5', 'ー２．５', ' −2.50 ', '-02.5']) expect(readNumber('doppler', written), written).toBe(-2.5);
    expect(['0', '-0', '−0.0', '-3.', '-.5'].map((written) => readNumber('doppler', written))).toEqual([0, 0, 0, -3, -0.5]);
    expect(Object.is(readNumber('doppler', '-0'), 0)).toBe(true);
  });
  it('数でないものと、範囲の外は読まない。符号を忘れても、黙って負の数にしない', () => {
    for (const written of ['', '-', '−', '.', '-.', 'abc', '-2,5', '1e0', '-1e0', '--1', '-2.5.1', '- 2', '0x1', '①', '²', 'Infinity', 'NaN', '−2−', '2.5', '0.1', '-5.0001', '-40']) expect(readNumber('doppler', written), written).toBeNull();
    expect([readNumber('doppler', '-5'), readNumber('moderator', '-40'), readNumber('moderator', '-40.1')]).toEqual([-5, -40, null]);
  });
  it('範囲は、定義の検査と同じ（DEF-07）', () => {
    expect([rangeOf('doppler'), rangeOf('moderator')]).toEqual([['−5', '0'], ['−40', '0']]);
  });
});

describe('標準と違う値の書き方（UI-10）', () => {
  const { ja, en } = TEXTS;
  const settings: Settings = { doppler: 0, moderator: -10.5, decay: false, auto: false };
  const controls: Controls = { rod: 0.175, load: 0.9, pump: false, pumpSpeed: 0.5, autoScram: false, boron: null };
  it('組み替えた値', () => {
    const list = (['doppler', 'moderator', 'decay', 'auto'] as const).map((key) => Object.values(differenceText({ kind: 'setting', key }, ja, plantOf('steady-1', settings), controls)));
    expect(list).toEqual([
      ['ドップラーの係数', '0 pcm/K', '−2.5 pcm/K'],
      ['減速材の係数', '−10.5 pcm/K', '−20 pcm/K'],
      ['崩壊熱', '無し', '有り'],
      ['自動スクラムの始めの値', '切', '入'],
    ]);
    expect([settingText('decay', STANDARD.pwr, en), settingText('decay', settings, en), settingText('auto', STANDARD.pwr, en), settingText('auto', settings, en)]).toEqual([en.settings.decay.on, en.settings.decay.off, en.controls.on, en.controls.off]);
  });
  it('いまの操作の値', () => {
    const list = (Object.keys(standardControls(plantOf('steady-1'))) as (keyof Controls)[]).filter((key) => key !== 'boron').map((key) => Object.values(differenceText({ kind: 'control', key }, ja, plantOf('steady-1', settings), controls)).join());
    expect(list.sort()).toEqual(['ポンプ,切,入', 'ポンプの回転,50%,100%', '制御棒,17.5%,20%', '自動スクラム,切,入', '負荷,90%,100%'].sort());
  });
});

describe('標準とわずかに違う値（1E-08）', () => {
  const controls: Controls = { rod: 0.2, load: 1, pump: true, pumpSpeed: 1, autoScram: true, boron: null };
  const tell = (key: 'rod' | 'load' | 'pumpSpeed' | 'boron', value: number, id: SampleId = 'steady-1'): readonly string[] => {
    const { value: now, standard } = differenceText({ kind: 'control', key }, TEXTS.ja, plantOf(id), { ...controls, [key]: value });
    return [now, standard];
  };
  it('ホウ素の濃度は、小数 1 桁までで、整数なら整数で書く。標準と同じ数字になるときだけ、丸めずに書く（6.8）', () => {
    expect([tell('boron', 790, 'xenon-day-1'), tell('boron', 795.24, 'xenon-day-1'), tell('boron', 1500, 'xenon-day-1'), tell('boron', 800.04, 'xenon-day-1'), tell('boron', 11, 'xenon-pit-1'), tell('boron', 10 - 1e-9, 'xenon-pit-1')]).toEqual([
      ['790 ppm', '800 ppm'],
      ['795.2 ppm', '800 ppm'],
      ['1,500 ppm', '800 ppm'],
      ['800.04 ppm', '800 ppm'],
      ['11 ppm', '10 ppm'],
      ['9.999999999 ppm', '10 ppm'],
    ]);
  });
  it('書くと標準と同じ数字になるときだけ、丸めずに書く', () => {
    expect([tell('rod', 0.2000001), tell('rod', 0.19999999), tell('rod', 0.2 + 1e-15), tell('load', 1 - 2 ** -53), tell('pumpSpeed', 0.9999999)]).toEqual([
      ['20.00001%', '20%'],
      ['19.999999%', '20%'],
      ['20.0000000000001%', '20%'],
      ['99.99999999999999%', '100%'],
      ['99.99999%', '100%'],
    ]);
    // 「20.00%」と「20%」も、同じ数字とみなす
    expect([tell('rod', 0.20001), tell('rod', 0.20004), tell('rod', 0.2001), tell('rod', 0.205), tell('load', 0.29)].map(([now]) => now)).toEqual(['20.001%', '20.004%', '20.01%', '20.5%', '29%']);
    // 数字が違えば、つまみと同じ桁に丸める
    expect([tell('rod', 0.123456), tell('load', 0.07 * 1.1)].map(([now]) => now)).toEqual(['12.35%', '7.7%']);
  });
  it('標準と違えば、いつも、標準と違う数字になる', () => {
    const random = randomNumbers(8);
    for (let count = 0; count < 2000; count += 1) {
      const value = 0.2 * (1 + (random() - 0.5) * 10 ** -Math.floor(random() * 17));
      const [now, standard] = tell('rod', value);
      if (value !== 0.2) expect(parseFloat(now!), String(value)).not.toBe(parseFloat(standard!));
      // 0.0001% に丸めてから、0.01% に丸める
      expect(Math.abs(parseFloat(now!) / 100 - value)).toBeLessThanOrEqual(0.0000506);
    }
  });
});

describe('差（UI-11）', () => {
  it('書いた数字と、必ず合う。ちょうど境目の値でも（1E-01）', () => {
    expect([fixed(100.05, 1), subtract(100, 100.05, 1)]).toEqual(['100.0', '±0.0']);
    expect([fixed(15.545, 2), fixed(15.532122380837693, 2), subtract(15.545, 15.532122380837693, 2)]).toEqual(['15.54', '15.53', '−0.01']);
    const numberIn = (written: string): number => Number(written.replace(/[±+,]/g, '').replace('−', '-'));
    const random = randomNumbers(3);
    for (let count = 0; count < 5000; count += 1) {
      const n = Math.floor(random() * 3);
      // 境目（末尾が 5）と、そのごく近く
      const [a, b] = [0, 1].map(() => (Math.round((random() - 0.5) * 4000) + 0.5) / 10 ** n + (random() < 0.5 ? 0 : (random() - 0.5) * 1e-12)) as [number, number];
      expect(numberIn(subtract(a, b, n)), `${a} → ${b}（${n} 桁）`).toBeCloseTo(numberIn(fixed(b, n)) - numberIn(fixed(a, n)), 9);
      expect(numberIn(signed(a, n)), `${a}（${n} 桁）`).toBe(numberIn(fixed(a, n)));
    }
  });
  it('書いた桁の数字で引く', () => {
    expect([subtract(100.04, 100.06, 1), subtract(100.06, 100.14, 1), subtract(100, 108.6, 1), subtract(108.6, 100, 1), subtract(-0.04, 0.04, 1), subtract(15.5, 15.514, 2), subtract(1000.4, 999.6, 0), subtract(-63.84, -10.04, 1)]).toEqual(['+0.1', '±0.0', '+8.6', '−8.6', '±0.0', '+0.01', '±0', '+53.8']);
  });
});
