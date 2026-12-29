// 沸騰水型の状態から読み出す値（設計書 7.5）。画面に出す数値は、ここで求める
import { boilingPoint } from '../constants';
import type { BwrPlant } from '../definition/bwr-compile';
import { decayHeat, thermalPower } from '../kinetics';
import { type RangeEnd, rangeEnd, type ReactivityParts, reactivityParts, type State, totalReactivity } from './state';
import { isBypassed, steamFlows, valveGoal } from './vessel';
import { balancedVoid, qualityAt } from './void';

/** その瞬間の値。熱は W、温度は K、圧力は Pa、反応度は比 */
export interface Readings {
  readonly type: 'bwr';
  /** 反応度の内訳と、その合計（PHY-18） */
  readonly reactivity: ReactivityParts & { readonly total: number };
  /** 核分裂の出力。定格を 1 とする。熱出力とは別の値（P12） */
  readonly neutron: number;
  /** 熱出力と、そのうちの崩壊熱 */
  readonly power: number;
  readonly decayPower: number;
  /** 発電。タービンが使う熱に、決めた効率を掛けた値。スクラムの後、蒸気が定格の 25% を下回っている間は 0（P59・P68） */
  readonly electric: number;
  readonly fuel: number;
  /** 沸点。炉心の水の温度は、これとみなす */
  readonly boilingPoint: number;
  readonly pressure: number;
  /** 炉心の平均の泡の割合と、いまの熱・流量・圧力で釣り合う値 */
  readonly void: number;
  readonly balancedVoid: number;
  /** 炉心の出口の、蒸気の割合（重さ） */
  readonly exitQuality: number;
  /** 再循環の流量。定格を 1 とする */
  readonly flow: number;
  readonly rod: number;
  /** タービンの弁の開きと、圧力の調整が目標にする開き */
  readonly valve: number;
  readonly valveGoal: number;
  /** 燃料から水、タービン、復水器への弁、逃がし弁、蒸気から水への熱 */
  readonly fuelToWater: number;
  readonly turbine: number;
  readonly bypass: number;
  readonly relief: number;
  readonly steamToWater: number;
  /** 計算の範囲の端に届いているか */
  readonly end: RangeEnd | null;
}

export function inspect(plant: BwrPlant, state: State): Readings {
  const { kinetics, rated, bubbles } = plant;
  const { neutron, decay, fuel, void: share, flow, pressure, valve, rod, scram } = state;
  const { fuelToWater, valve: steam, relief, steamToWater } = steamFlows(plant, state);
  const isOff = isBypassed(plant, scram !== null, steam);
  const turbine = isOff ? 0 : steam;
  const parts = reactivityParts(plant, rod, state);
  const heat = fuelToWater / rated.power;
  return Object.freeze({
    type: 'bwr',
    reactivity: Object.freeze({ ...parts, total: totalReactivity(parts) }),
    neutron,
    power: rated.power * thermalPower(kinetics, neutron, decay),
    decayPower: rated.power * decayHeat(kinetics, decay),
    electric: (turbine * rated.electric) / rated.power,
    fuel,
    boilingPoint: boilingPoint(pressure),
    pressure,
    void: share,
    balancedVoid: balancedVoid(bubbles, heat, flow, pressure),
    exitQuality: qualityAt(bubbles, heat, flow),
    flow,
    rod,
    valve,
    valveGoal: valveGoal(plant, pressure),
    fuelToWater,
    turbine,
    bypass: isOff ? steam : 0,
    relief,
    steamToWater,
    end: rangeEnd(plant, state),
  });
}
