import type { Controls, Plant } from '../engine';
import { BORON_GOALS, BUILD_RANGES, controlOf, type Difference, type NumberKey, type SettingKey, type Settings, settingsOf, standardControls, standardOf } from '../share/experiment';
import { controlName } from './events';
import { concentration, knobPercent } from './format';
import type { Text } from './index';

// 組み替える数の書き方と読み方（docs/architecture.md 5.11・7.8・9.8）。単位は、定義の JSON と同じ。
// 書いた文字を読み戻すと、いつも同じ値になる。違う値が、同じ文字になることも無い。

/** 係数の単位。温度 1 K か、泡の割合 1% あたり */
export const COEFFICIENT_UNITS: Readonly<Record<NumberKey, string>> = { doppler: 'pcm/K', moderator: 'pcm/K', void: 'pcm/%' };

/** 数を、丸めず、指数の形にもせずに書く。桁は、読み戻すと同じ値になる、いちばん短いもの。負の符号は「−」 */
export const writeNumber = (value: number): string => writeShifted(value, 0);
/** `writeNumber()` と同じ。ただし、小数点を右へ `shift` 桁動かす */
function writeShifted(value: number, shift: number): string {
  const [mantissa = '', exponent] = Math.abs(value).toExponential().split('e');
  const digits = mantissa.replace('.', '');
  const point = Number(exponent) + 1 + shift; // 小数点の左の桁の数
  const whole = point > 0 ? digits.slice(0, point).padEnd(point, '0') : '0';
  const rest = point > 0 ? digits.slice(point) : digits.padStart(digits.length - point, '0');
  return `${value < 0 ? '−' : ''}${whole}${rest === '' ? '' : `.${rest}`}`;
}
/** 書ける範囲 */
export const rangeOf = (key: NumberKey): readonly [min: string, max: string] => [writeNumber(BUILD_RANGES[key].min), writeNumber(BUILD_RANGES[key].max)];
/** 欄に書いてよい文字の数。いまの値を書いた文字のほうが長ければ、それも書き直せるようにする */
export const longestOf = (now: number): number => Math.max(12, writeNumber(now).length);

const NUMBER = /^-?(?:\d+(?:\.\d*)?|\.\d+)$/;
/** 全角の数字と小数点を半角に、負の符号とみなす字を `-` にする。「ー」は、日本語の入力のまま `-` を打つと出る */
const narrow = (written: string): string => written.replace(/[０-９．]/g, (wide) => String.fromCharCode(wide.charCodeAt(0) - 0xfee0)).replace(/^[−－ー]/, '-');
/** 欄に書いた数を読む。数でないか、範囲の外なら null */
export function readNumber(key: NumberKey, written: string): number | null {
  const text = narrow(written.trim());
  if (!NUMBER.test(text)) return null;
  const value = Number(text) + 0; // -0 を 0 にそろえる
  const { min, max } = BUILD_RANGES[key];
  return value >= min && value <= max ? value : null;
}

/** ホウ素の目標の欄に書いた数（ppm）を読む。受け付けるのは、範囲の中の整数だけ（P36）。ほかは null */
export function readBoron(written: string): number | null {
  const text = narrow(written.trim());
  const value = Number(text);
  return /^\d+$/.test(text) && value >= BORON_GOALS.min && value <= BORON_GOALS.max ? value : null;
}
/** ホウ素の目標を、欄に書く。小数 1 桁までで、整数なら整数で書く。読み戻せるように、3 桁ごとの区切りは入れない */
export const writeBoron = (ppm: number): string => String(Number(ppm.toFixed(1)));

/** 標準と違う値 1 つの、名前、いまの値、標準の値 */
export function differenceText({ kind, key }: Difference, text: Text, plant: Plant, controls: Controls): { readonly name: string; readonly value: string; readonly standard: string } {
  if (kind === 'setting') return { name: text.settings.names[key], value: settingText(key, settingsOf(plant), text), standard: settingText(key, standardOf(plant), text) };
  const isBoron = key === 'boron';
  /** 自動の調整を計算する原子炉の棒。標準は「自動」なので、位置ではなく、手で動かすことを書く（9.8） */
  const isRodMode = key === 'rod' && plant.rodControl !== null;
  const write = (value: number | boolean | null): string => {
    if (isRodMode) return value === null ? text.controls.rodAuto : text.controls.rodManual;
    if (typeof value === 'number') return isBoron ? `${concentration(value)} ppm` : knobPercent(value);
    if (key === 'valve') return text.bwr.controls.free;
    return value ? text.controls.on : text.controls.off;
  };
  const [now, standard] = [controlOf(controls, key), write(controlOf(standardControls(plant), key))];
  // 共有 URL からは、標準とわずかに違う値も入る。同じ数字が並ばないように、そのときだけ、丸めずに書く（1E-08）
  const numberIn = (written: string): number => parseFloat(written.replace(',', ''));
  const isSame = numberIn(write(now)) === numberIn(standard); // 「20.00%」と「20%」も、同じ数字
  return { name: controlName(plant.type, key, text), value: typeof now !== 'number' || isRodMode || !isSame ? write(now) : isBoron ? `${writeNumber(now)} ppm` : `${writeShifted(now, 2)}%`, standard };
}
/** 組み替える値 1 つ。数には、単位を付ける */
export function settingText(key: SettingKey, settings: Settings, { settings: { decay }, controls }: Text): string {
  if (key === 'decay') return settings.decay ? decay.on : decay.off;
  if (key === 'auto' || key === 'rodAuto') return settings[key] ? controls.on : controls.off;
  return `${writeNumber(settings[key] ?? 0)} ${COEFFICIENT_UNITS[key]}`;
}
