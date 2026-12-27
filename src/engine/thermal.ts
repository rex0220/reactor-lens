// 熱の伝わり方、流量、タービンと 2 次系の弁（PHY-04・PHY-08・PHY-09。設計書 3.3、AD-04・AD-09）
import { TURBINE_FLOW_SLOPE, TURBINE_VALVE_LIMIT } from './constants';
import type { Plant } from './definition/compile';

/** 3 つの温度（K）と、流量（定格を 1 とする） */
export interface Thermal {
  readonly fuel: number;
  readonly water: number;
  readonly steamSide: number;
  readonly flow: number;
}

/** その瞬間に伝わる熱（W） */
export interface HeatFlows {
  readonly fuelToWater: number;
  readonly waterToSteam: number;
  /** タービンが使う熱と、2 次系の弁から逃げる熱 */
  readonly turbine: number;
  readonly dump: number;
}

/** 流量が減ると、水の側の伝わりにくさが、流量の −0.8 乗で増える。`share` は、定格のときの、その分の割合 */
export const resistanceFactor = (share: number, flow: number): number => 1 - share + share * flow ** -0.8;

/** 温度・流量・負荷から、伝わる熱を求める。 */
export function heatFlows({ heat, rated, secondary }: Plant, { fuel, water, steamSide, flow }: Thermal, load: number): HeatFlows {
  // 蒸気の圧力が下がると、弁を全開にしても、要求どおりには出せない
  const passable = TURBINE_VALVE_LIMIT * Math.exp(TURBINE_FLOW_SLOPE * (steamSide - rated.steamSide));
  return {
    fuelToWater: (fuel - water) / (heat.fuelResistance * resistanceFactor(heat.filmShare, flow)),
    waterToSteam: (water - steamSide) / (heat.steamResistance * resistanceFactor(heat.tubeShare, flow)),
    turbine: rated.power * Math.min(load, passable),
    dump: Math.min(Math.max(0, secondary.dumpSlope * (steamSide - secondary.dumpFrom)), secondary.dumpMax),
  };
}

/** ポンプが水を押す力。定格の流量を保つ力を 1 とし、浮く力の分を除く。止めたら 0 */
export const pumpHead = ({ flow }: Plant, running: boolean, speed: number): number => (running ? speed * speed * (1 - flow.buoyancy) : 0);

/** 温まった水が浮く力。`fuelToWater` は、燃料から水へ伝わる熱（W） */
export const liftForce = ({ flow, rated }: Plant, fuelToWater: number, speed: number): number => (flow.buoyancy * (fuelToWater / rated.power)) / speed;

/** 温度と流量の、1 秒あたりの変化。`power` は熱出力（W）、`head` はポンプの力、`flows` は `at` での熱 */
export function thermalRates(plant: Plant, at: Thermal, flows: HeatFlows, power: number, head: number): Thermal {
  const { heat, flow } = plant;
  const lift = liftForce(plant, flows.fuelToWater, at.flow);
  return {
    fuel: (power - flows.fuelToWater) / heat.fuelCapacity,
    water: (flows.fuelToWater - flows.waterToSteam) / heat.waterCapacity,
    steamSide: (flows.waterToSteam - flows.turbine - flows.dump) / heat.steamSideCapacity,
    flow: (head - at.flow * at.flow + lift) / flow.coastdown,
  };
}

/** `rates` の速さで `seconds` 秒進めた値 */
export const moveThermal = (from: Thermal, rates: Thermal, seconds: number): Thermal => ({
  fuel: from.fuel + rates.fuel * seconds,
  water: from.water + rates.water * seconds,
  steamSide: from.steamSide + rates.steamSide * seconds,
  flow: from.flow + rates.flow * seconds,
});

/** 炉心の出口と入口の、水の温度の差（K）。1 次系の平均の温度から、上下に半分ずつ離れる */
export const coreRise = ({ rated }: Plant, fuelToWater: number, flow: number): number => (rated.rise * (fuelToWater / rated.power)) / flow;
