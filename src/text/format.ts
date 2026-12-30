// 数値の書き方。値は計算の結果（SI 単位と、比）をそのまま受け取り、ここでは換算と、桁と、単位だけを決める（docs/architecture.md 5.9）。

const KELVIN_AT_ZERO = 273.15;

/**
 * 書く桁に丸めた数。画面に書く数は、どれも、ここで丸める。`toLocaleString` に丸めさせると、
 * ちょうど境目の値（100.05 など）で `toFixed` と食い違う（1E-01）。解説の、書いた数字どうしの比べ（src/explain/digest.ts の `written`）も、同じ丸め方。
 */
const rounded = (value: number, n: number): number => Number(value.toFixed(n));
/** 小数 n 桁。3 桁ごとに区切り、負の数は「−」で書く。「−0.0」とは書かない */
export function fixed(value: number, n: number): string {
  const near = rounded(value, n);
  const text = Math.abs(near).toLocaleString('en-US', { minimumFractionDigits: n, maximumFractionDigits: n });
  return near < 0 ? `−${text}` : text;
}
/** 正の数に + を、書いた桁で 0 なら ± を付ける */
export function signed(value: number, n: number): string {
  const near = rounded(value, n);
  return `${near === 0 ? '±' : near > 0 ? '+' : ''}${fixed(near, n)}`;
}
/** 書いた桁の数字で引いた差（5.11） */
export const subtract = (from: number, to: number, n: number): string => signed(rounded(to, n) - rounded(from, n), n);
/** 割合を % で書く */
export const percent = (share: number, n: number): string => `${fixed(share * 100, n)}%`;
/** 操作の値。いらない小数は書かない。`0.17 * 100` のような端数は、出さない */
export function knobPercent(share: number): string {
  const value = Math.round(share * 1e6) / 1e4;
  return `${fixed(value, Number.isInteger(value) ? 0 : Number.isInteger(value * 10) ? 1 : 2)}%`;
}

/** ホウ素の濃度（ppm）の数。小数 1 桁までで、整数なら整数で書く */
export const concentration = (ppm: number): string => fixed(ppm, Number.isInteger(rounded(ppm, 1)) ? 0 : 1);
/** 熱と発電（W を受け取る） */
export const megawatts = (watts: number): string => fixed(watts / 1e6, 0);
export const inCelsius = (kelvins: number): number => kelvins - KELVIN_AT_ZERO;
export const celsius = (kelvins: number, n: number): string => `${fixed(inCelsius(kelvins), n)} ℃`;
/** 温度の差。1 K の差は、1 ℃ の差 */
export const difference = (kelvins: number, n: number): string => `${fixed(kelvins, n)} ℃`;
/** 圧力。沸騰水型は、わずかな動きが見えるように、3 桁で書く（7.8） */
export const pressure = (pascals: number, n: 2 | 3 = 2): string => `${fixed(pascals / 1e6, n)} MPa`;
/** 反応度の数だけ。単位は、図の見出しに書く */
export const pcm = (rho: number): string => signed(rho * 1e5, 1);
/** 反応度の図の数（P39）。10,000 pcm 以上なら、小数を書かない。欄を広げて、棒の場所を狭めないため */
export const barPcm = (rho: number): string => (Math.abs(rounded(rho * 1e5, 1)) >= 10_000 ? signed(rho * 1e5, 0) : pcm(rho));
export const reactivity = (rho: number): string => `${pcm(rho)} pcm`;
/** 出入りした熱（J を受け取る）。`largest` は、並べて書く中でいちばん大きいもので、これで桁をそろえる */
export const megajoules = (joules: number, largest: number): string => `${signed(joules / 1e6, largest >= 1e10 ? 0 : largest >= 1e8 ? 1 : 2)} MJ`;
export const cubicMetres = (value: number): string => `${fixed(value, 1)} m³`;

export interface TimeUnits {
  readonly hour: string;
  readonly minute: string;
  readonly second: string;
}
const HUNDREDTHS = 100;
/**
 * 始めからの時刻。「11.13 秒」「10 分 0 秒」「1 時間 0 分 0 秒」のように書く。
 * `digits` を渡せば、その桁で切り捨てる。動いている間、桁が増えたり減ったりしないようにするため。
 * 省けば、100 分の 1 秒までで、いらない 0 を書かない。
 */
export function clock(seconds: number, { hour, minute, second }: TimeUnits, digits?: 0 | 1): string {
  // 先に全体を丸める。秒だけを丸めると、「1 分 60 秒」になることがある
  const total = digits === undefined ? Math.round(seconds * HUNDREDTHS) : Math.floor(seconds * 10 ** digits + 1e-6) * (HUNDREDTHS / 10 ** digits);
  const [hours, minutes, rest] = [Math.floor(total / 360_000), Math.floor(total / 6000) % 60, total % 6000];
  const n = digits ?? (rest % 100 === 0 ? 0 : rest % 10 === 0 ? 1 : 2);
  return `${hours > 0 ? `${fixed(hours, 0)} ${hour} ` : ''}${total >= 6000 ? `${minutes} ${minute} ` : ''}${fixed(rest / HUNDREDTHS, n)} ${second}`;
}
/** 短い時刻。「0:00」「1:26:40」。秒より細かい端数は、切り上げる。残っている、いちばん古い記録より前の時刻を書かないため（1E-06） */
export function shortClock(seconds: number): string {
  const whole = Math.ceil(seconds - 1e-6);
  const two = (value: number): string => String(value).padStart(2, '0');
  const [hours, minutes, rest] = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60];
  return hours > 0 ? `${hours}:${two(minutes)}:${two(rest)}` : `${minutes}:${two(rest)}`;
}

// 小さい値（設計書 8.8）。定格の 100 億分の 1 から定格までを、大きさの分かる字で書く。起動の原子炉だけで使う。
// 先に桁を丸め、丸めた数から、書き方を選んで字を作る。丸めるのは 1 回だけ。

/** 書いた字と、丸めた数。増えたか減ったかは、この数で比べる */
export interface Written {
  readonly text: string;
  readonly value: number;
}
/** いちばん下の桁が、10 の何乗の位かも持つ */
export interface Placed extends Written {
  readonly place: number;
}

/** n 桁の数字に丸めた数 */
const roughly = (value: number, n: number): number => Number(value.toPrecision(n));
/** 10 の何乗の位から始まる数か */
const exponentOf = (value: number): number => Number(value.toExponential().split('e')[1]);
const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const powerOfTen = (exponent: number): string => `10${exponent < 0 ? '⁻' : ''}${[...String(Math.abs(exponent))].map((digit) => RAISED[Number(digit)]).join('')}`;
/** 丸めた数を、n 桁の数字で書く */
const digitsOf = (near: number, n: number): string => fixed(near, Math.max(0, n - 1 - exponentOf(near)));
/** 「7.7×10⁻⁸」 */
const scientific = (near: number, n: number): string => `${near.toExponential(n - 1).split('e')[0]}×${powerOfTen(exponentOf(near))}`;
/** 大きさだけを `write` で書き、負の数に「−」を付ける */
function mirrored(value: number, write: (size: number) => Placed): Placed {
  const written = write(Math.abs(value));
  return value < 0 && written.value !== 0 ? { ...written, text: `−${written.text}`, value: -written.value } : written;
}
/** 書いた数どうしの差を、同じ書き方で書く。桁は、2 つの数の、粗いほうにそろえる。`write` は、値と、数字の桁を受け取る */
export function gapText(from: Placed, to: Placed, write: (value: number, n: number) => Placed): string {
  const gap = roughly(to.value - from.value, 12); // 引き算の丸めを除く
  if (gap === 0) return `±${write(0, 1).text}`;
  const { text } = write(gap, Math.max(exponentOf(gap) - Math.max(from.place, to.place) + 1, 1));
  return gap > 0 ? `+${text}` : text;
}

/** これより小さい割合（%）は、10 の何乗かを付けて書く。波形の目盛りの字も、同じ境で分ける */
const LEAST_PLAIN = -4;
/** 割合（%）の数。`n` は、1% より小さいときの、数字の桁 */
export const smallPercent = (value: number, n = 2): Placed =>
  mirrored(value, (size) => {
    const near = roughly(size, n);
    if (near === 0) return { text: '0', value: 0, place: -Infinity };
    if (near >= 1) return { text: fixed(size, 1), value: rounded(size, 1), place: -1 };
    return { text: exponentOf(near) >= LEAST_PLAIN ? digitsOf(near, n) : scientific(near, n), value: near, place: exponentOf(near) + 1 - n };
  });
/** 1 目盛りごとに 10 倍になる縦軸の、目盛りの字 */
export const decade = (exponent: number): string => (exponent >= LEAST_PLAIN ? fixed(10 ** exponent, Math.max(0, -exponent)) : powerOfTen(exponent));

/** これより小さい熱（W）は、10 の何乗かを付けて書く */
const LEAST_WATTS = 0.001;
/** 熱（W を受け取る）。`large` は、100 万 W 以上のときの単位 */
export const smallHeat = (watts: number, large: 'MWt' | 'MW'): Placed =>
  mirrored(watts, (size) => {
    const near = roughly(size, 3);
    if (near === 0) return { text: '0 W', value: 0, place: -Infinity };
    if (near >= 1e8) return { text: `${megawatts(size)} ${large}`, value: rounded(size / 1e6, 0) * 1e6, place: 6 };
    if (near < LEAST_WATTS) return { text: `${scientific(near, 3)} W`, value: near, place: exponentOf(near) - 2 };
    const [unit, name] = near >= 1e6 ? [1e6, large] : near >= 1e3 ? [1e3, 'kW'] : [1, 'W'];
    return { text: `${digitsOf(near / unit, 3)} ${name}`, value: near, place: exponentOf(near) - 2 };
  });
/** 出入りした熱（J を受け取る）。`megajoules()` と同じく、いちばん大きいものにそろえる。小さければ、単位も替える */
export function smallJoules(joules: number, largest: number): string {
  if (largest >= 1e6) return megajoules(joules, largest);
  return largest >= 1e3 ? `${signed(joules / 1e3, 2)} kJ` : `${signed(joules, 2)} J`;
}

/** 倍率に付ける、大きい数の単位。大きいものから */
export type LargeUnits = readonly (readonly [least: number, name: string])[];
/** 倍率の数。`n` は、数字の桁 */
export const multiple = (value: number, units: LargeUnits, n = 3): Placed =>
  mirrored(value, (size) => {
    const near = roughly(size, n);
    if (near === 0) return { text: '0', value: 0, place: -Infinity };
    const place = exponentOf(near) + 1 - n;
    if (near < 0.01) return { text: scientific(near, n), value: near, place };
    const [unit, name] = units.find(([least]) => near >= least) ?? [1, ''];
    return { text: `${digitsOf(near / unit, n)}${name}`, value: near, place };
  });

/** 10 倍になるまでの時間（秒を受け取る）。`under` は、1 秒より短いときの字 */
export function tenfoldTime(seconds: number, { hour, minute, second }: TimeUnits, under: string): Written {
  if (seconds < 1) return { text: under, value: 0 };
  const whole = Math.round(seconds);
  if (whole < 60) return { text: `${whole} ${second}`, value: whole };
  if (whole < 3600) return { text: `${Math.floor(whole / 60)} ${minute} ${whole % 60} ${second}`, value: whole };
  // 丸めるのは 1 回だけ。`whole` から作ると、2 回になる
  return { text: `${fixed(seconds / 3600, 1)} ${hour}`, value: rounded(seconds / 3600, 1) * 3600 };
}

/** 「10⁻⁸」を、読み上げられる字に替える。無ければ、そのまま */
export const spoken = (written: string, say: (exponent: string) => string): string => written.replace(/10(⁻?)([⁰¹²³⁴-⁹]+)/g, (_, minus: string, digits: string) => say(`${minus && '-'}${[...digits].map((digit) => RAISED.indexOf(digit)).join('')}`));

/** 出力と熱の書き方。割合は定格を 1 とし、熱は W */
export interface PowerWriter {
  readonly share: (share: number) => string;
  /** 原子炉の熱（MWt） */
  readonly thermal: (watts: number) => string;
  /** 出入りする熱（MW） */
  readonly heat: (watts: number) => string;
}
const USUAL: PowerWriter = { share: (share) => percent(share, 1), thermal: (watts) => `${megawatts(watts)} MWt`, heat: (watts) => `${megawatts(watts)} MW` };
const SMALL: PowerWriter = { share: (share) => `${smallPercent(share * 100).text}%`, thermal: (watts) => smallHeat(watts, 'MWt').text, heat: (watts) => smallHeat(watts, 'MW').text };
/** その原子炉の書き方。起動の原子炉だけ、小さい値の書き方にする */
export const writerFor = ({ startup }: { readonly startup: object | null }): PowerWriter => (startup === null ? USUAL : SMALL);
