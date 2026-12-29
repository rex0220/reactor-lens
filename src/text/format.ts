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
