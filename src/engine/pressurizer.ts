// 加圧器の圧力と逃がし弁（PHY-05。設計書 3.3・3.4、AD-05・AD-10）
import { FLASHING, PRESSURE_CONTROL, STEAM_STIFFNESS } from './constants';
import type { Plant } from './definition/compile';

export interface PressureState {
  /** 蒸気の圧力（Pa） */
  readonly pressure: number;
  /** 水が沸き始める圧力（Pa）。蒸気の圧力より高くならない */
  readonly boilingPressure: number;
  readonly reliefOpen: boolean;
}

export interface PressureStep extends PressureState {
  /** 逃がし弁が開いたか閉じた時刻。刻みの初めを 0、終わりを 1 とする。動かなければ `null` */
  readonly switchedAt: number | null;
}

/** 加圧器の蒸気と水の体積（m³）。`water` は、1 次系の平均の温度（K） */
export const steamVolume = ({ pressurizer, rated }: Plant, water: number): number => pressurizer.steam - pressurizer.expansion * (water - rated.water);
export const waterVolume = ({ pressurizer, rated }: Plant, water: number): number => pressurizer.water + pressurizer.expansion * (water - rated.water);

/** `from` で 0、`to` で 1 になる、直線の働き。外は 0 と 1 */
const ramp = (value: number, from: number, to: number): number => Math.min(Math.max(0, (value - from) / (to - from)), 1);

/** 1 次系の平均の温度が `waterFrom` から `waterTo`（K）へ変わる間に、圧力を 1 刻み進める。 */
export function advancePressure(plant: Plant, state: PressureState, waterFrom: number, waterTo: number, pumpRunning: boolean): PressureStep {
  const { pressurizer, tickSeconds } = plant;
  // 圧力が 1 Pa 下がるときに増える体積（m³）。蒸気が広がる分と、水が沸く分
  const steamGive = steamVolume(plant, waterTo) / STEAM_STIFFNESS;
  const waterGive = FLASHING * waterVolume(plant, waterTo);
  const swell = pressurizer.expansion * (waterTo - waterFrom);
  const relief = pressurizer.reliefFlow * tickSeconds;
  const released = state.reliefOpen ? relief : 0;

  // スプレーとヒーターは、膨らみの半分が済んだ圧力で効かせる。逃がし弁が開いている間は、スプレーは全開なので、弁の分は入れなくてよい
  const middle = state.pressure + swell / steamGive / 2;
  const { target, sprayFull, heaterFull } = PRESSURE_CONTROL;
  // スプレーは、ポンプの力で水を送るので、ポンプが止まっていれば効かない
  const sprayed = pumpRunning ? pressurizer.spray * tickSeconds * ramp(middle, target, sprayFull) : 0;
  const heated = pressurizer.heater * tickSeconds * ramp(middle, target, heaterFull);

  // まず、蒸気だけが縮むか広がり、ヒーターの熱は、水が沸き始める圧力を上げる、とする。
  // 蒸気の圧力のほうが低くなったら、水が沸いて、2 つが同じになる。その値は、体積の変わりやすさで重みを付けた平均で、3.3 の 2 つの式と同じ答え
  let pressure = state.pressure + (swell - sprayed - released) / steamGive;
  let boilingPressure = state.boilingPressure + heated / waterGive;
  if (pressure < boilingPressure) pressure = boilingPressure = (pressure * steamGive + boilingPressure * waterGive) / (steamGive + waterGive);

  // 逃がし弁が開閉の圧力を越えたら、越えた時刻から後の分だけ、出た蒸気を足し引きする（AD-05）
  const limit = state.reliefOpen ? pressurizer.reliefClose : pressurizer.reliefOpen;
  const crossed = state.reliefOpen ? pressure < limit : pressure > limit;
  if (!crossed) return { pressure, boilingPressure, reliefOpen: state.reliefOpen, switchedAt: null };
  const switchedAt = (limit - state.pressure) / (pressure - state.pressure);
  const late = (relief * (1 - switchedAt)) / steamGive;
  return { pressure: pressure + (state.reliefOpen ? late : -late), boilingPressure, reliefOpen: !state.reliefOpen, switchedAt };
}
