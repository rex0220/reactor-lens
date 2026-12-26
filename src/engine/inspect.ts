// 状態から読み出す値（設計書 3.7）。画面に出す数値は、ここで求める
import { boilingPoint } from './constants';
import type { Plant } from './definition/compile';
import { decayHeat, type ReactivityParts, thermalPower, totalReactivity } from './kinetics';
import { waterVolume } from './pressurizer';
import { boilingMargin, currentReactivity, type RangeEnd, rangeEnd, type State } from './state';
import { coreRise, type HeatFlows, heatFlows } from './thermal';

/** その瞬間の値。熱は W、温度は K、圧力は Pa、反応度は比 */
export interface Readings extends HeatFlows {
  /** 反応度の内訳と、その合計（PHY-01） */
  readonly reactivity: ReactivityParts & { readonly total: number };
  /** 核分裂の出力。定格を 1 とする。熱出力とは別の値（P12） */
  readonly neutron: number;
  /** 熱出力と、そのうちの崩壊熱 */
  readonly power: number;
  readonly decayPower: number;
  /** 発電。タービンが使う熱に、決めた効率を掛けた値（PHY-08） */
  readonly electric: number;
  readonly fuel: number;
  readonly water: number;
  readonly steamSide: number;
  /** 炉心の入口と出口の温度 */
  readonly inlet: number;
  readonly outlet: number;
  /** 沸点と、沸騰までの余裕（沸点と出口の温度の差） */
  readonly boilingPoint: number;
  readonly boilingMargin: number;
  readonly pressure: number;
  /** 加圧器の水の量（m³） */
  readonly pressurizerWater: number;
  /** 流量。定格を 1 とする */
  readonly flow: number;
  /** 計算の範囲の端に届いているか */
  readonly end: RangeEnd | null;
}

export function inspect(plant: Plant, state: State): Readings {
  const { kinetics, rated } = plant;
  const { neutron, decay, fuel, water, steamSide, pressure, flow } = state;
  const flows = heatFlows(plant, state, state.load);
  const parts = currentReactivity(plant, state);
  const half = coreRise(plant, flows.fuelToWater, flow) / 2;
  return Object.freeze({
    ...flows,
    reactivity: Object.freeze({ ...parts, total: totalReactivity(parts) }),
    neutron,
    power: rated.power * thermalPower(kinetics, neutron, decay),
    decayPower: rated.power * decayHeat(kinetics, decay),
    electric: (flows.turbine * rated.electric) / rated.power,
    fuel,
    water,
    steamSide,
    inlet: water - half,
    outlet: water + half,
    boilingPoint: boilingPoint(pressure),
    boilingMargin: boilingMargin(plant, state),
    pressure,
    pressurizerWater: waterVolume(plant, water),
    flow,
    end: rangeEnd(plant, state),
  });
}
