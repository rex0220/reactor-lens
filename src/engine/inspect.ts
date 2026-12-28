// 加圧水型の状態から読み出す値（設計書 3.7）。画面に出す数値は、ここで求める
import { boilingPoint, scramShare } from './constants';
import type { Plant } from './definition/compile';
import { decayHeat, type ReactivityParts, thermalPower, totalReactivity } from './kinetics';
import { waterVolume } from './pressurizer';
import { type SlowState, type XenonRates, xenonRates } from './slow';
import { boilingMargin, currentReactivity, droppingFor, type RangeEnd, rangeEnd, rodsOut, type State } from './state';
import { coreRise, type HeatFlows, heatFlows, liftForce, pumpHead } from './thermal';

/** その瞬間の値。熱は W、温度は K、圧力は Pa、反応度は比 */
export interface Readings extends HeatFlows {
  readonly type: 'pwr';
  /** 反応度の内訳と、その合計（PHY-01） */
  readonly reactivity: ReactivityParts & { readonly total: number };
  /** 棒を全部抜いたときの反応度（PHY-16） */
  readonly rodsOut: number;
  /** ヨウ素・キセノン・ホウ素の量と、キセノンの増減の内訳。計算しない実験では `null` */
  readonly slow: (SlowState & { readonly rates: XenonRates }) | null;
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
  /** 流れを動かす力（ポンプと、温まった水の浮く力）と、止める力（こすれ）。定格の流量を保つ力を 1 とする */
  readonly forces: { readonly pump: number; readonly lift: number; readonly friction: number };
  /** スクラムで落ちた棒の、入った反応度の割合（0〜1）。スクラムしていなければ `null` */
  readonly dropped: number | null;
  /** 計算の範囲の端に届いているか */
  readonly end: RangeEnd | null;
}

export function inspect(plant: Plant, state: State): Readings {
  const { kinetics, rated } = plant;
  const { neutron, slow, decay, fuel, water, steamSide, pressure, flow, controls } = state;
  const dropping = droppingFor(plant, state);
  const flows = heatFlows(plant, state, state.load);
  const parts = currentReactivity(plant, state);
  const half = coreRise(plant, flows.fuelToWater, flow) / 2;
  return Object.freeze({
    type: 'pwr',
    ...flows,
    reactivity: Object.freeze({ ...parts, total: totalReactivity(parts) }),
    rodsOut: rodsOut(plant, parts),
    slow: plant.slow && slow && Object.freeze({ ...slow, rates: Object.freeze(xenonRates(plant.slow, slow, neutron)) }),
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
    forces: Object.freeze({ pump: pumpHead(plant, controls.pump, controls.pumpSpeed), lift: liftForce(plant, flows.fuelToWater, flow), friction: flow * flow }),
    dropped: dropping === null ? null : scramShare(dropping),
    end: rangeEnd(plant, state),
  });
}
