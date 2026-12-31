// 単位の換算（ENG-06）。計算の中は SI 単位（W、J、K、Pa、s、kg、m³）で、反応度は比で持つ。
// 換算は、定義を読む所（definition/compile.ts）と、画面へ出す所だけで行う。

/** 0 ℃ は何 K か */
const ZERO_CELSIUS = 273.15;
export const toKelvin = (celsius: number): number => celsius + ZERO_CELSIUS;
export const toCelsius = (kelvin: number): number => kelvin - ZERO_CELSIUS;

/** 1 MW は何 W か。1 MJ は何 J か、にも使う */
export const MEGA = 1e6;
/** 1 MPa は何 Pa か */
export const MPA = 1e6;

// 比に直すときは、割り算にする。`110 * 0.01` は 1.1 からわずかにずれるが、`110 / 100` はちょうど 1.1 になる
export const fromPercent = (percent: number): number => percent / 100;
export const fromPcm = (pcm: number): number => pcm / 100_000;
export const fromMinutes = (minutes: number): number => minutes * 60;
export const fromHours = (hours: number): number => hours * 3600;
export const fromMicroseconds = (microseconds: number): number => microseconds / 1e6;

/** 予定の操作の時刻は、0.1 秒の倍数。1 秒に何個あるか */
export const TENTHS = 10;
