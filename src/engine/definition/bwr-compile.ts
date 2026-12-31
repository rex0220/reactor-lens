// 沸騰水型の定義を、SI 単位に直し、釣り合った初めの状態を求める（DEF-04・ENG-06。設計書 7.3・7.4）
import { boilingPoint, rodShare, TICKS_PER_SECOND } from '../constants';
import { firstTrip, initialState, rangeEnd } from '../bwr/state';
import type { Turbine, Vessel } from '../bwr/vessel';
import { balancedVoid, type Bubbles } from '../bwr/void';
import { DEPRESSURIZED, STEAM_HEAT, WATER_HEAT } from '../bwr/constants';
import { fromPcm, fromPercent, MEGA, MPA, toKelvin } from '../units';
import type { BwrControlChange, BwrDefinition } from './bwr-types';
import { compileKinetics, deepFreeze, type Kinetics, tickAt, tickLength } from './compile';

/** 操作の変更を、比に直したもの。書いてある項目だけを変える */
export type BwrChange = BwrControlChange;

/** 検査を通った、沸騰水型の原子炉。中まで凍結してあり、動かしている間は変わらない（DEF-05）。値は SI 単位（ENG-06） */
export interface BwrPlant {
  readonly type: 'bwr';
  readonly definition: BwrDefinition;
  readonly ticksPerSecond: number;
  readonly tickSeconds: number;
  /** 定格の、熱出力と発電（W）、圧力（Pa） */
  readonly rated: { readonly power: number; readonly electric: number; readonly pressure: number };
  readonly kinetics: Kinetics;
  /** 反応度の内訳（PHY-18）。燃料 1 K あたり、泡の割合 1（100%）あたり、棒の全部の効き目。`rodRate` は、ふだんの棒の速さ（1/s） */
  readonly reactivity: { readonly doppler: number; readonly void: number; readonly rodWorth: number; readonly rodRate: number };
  readonly bubbles: Bubbles;
  readonly vessel: Vessel;
  readonly turbine: Turbine;
  /** 再循環の流量を変える速さ。定格を 1 とする（1/s） */
  readonly flowRate: number;
  /** 自動スクラムの条件（PHY-22）。出力は定格を 1 とし、圧力は Pa */
  readonly trips: { readonly power: number; readonly highPressure: number };
  /** キセノンとホウ素は計算しない（Q27） */
  readonly slow: null;
  /** 起動は、加圧水型だけ（DEF-15） */
  readonly startup: null;
  /** 制御棒の自動の調整も、加圧水型だけ（DEF-17） */
  readonly rodControl: null;
  /** 計算の範囲の端にする、燃料の温度（K） */
  readonly fuelLimit: number;
  /** 釣り合った初めの状態。反応度は、ここからの変化で表す */
  readonly start: {
    readonly power: number;
    readonly rod: number;
    readonly autoScram: boolean;
    readonly fuel: number;
    readonly void: number;
    readonly pressure: number;
    readonly valve: number;
  };
  readonly schedule: readonly { readonly tick: number; readonly change: BwrChange }[];
}

/** 操作の % を、比に直す。弁の `null` は、そのまま残す */
function compileChange({ rod, flow, valve, ...switches }: BwrControlChange): BwrChange {
  return {
    ...switches,
    ...(rod === undefined ? {} : { rod: fromPercent(rod) }),
    ...(flow === undefined ? {} : { flow: fromPercent(flow) }),
    ...(valve === undefined ? {} : { valve: valve === null ? null : fromPercent(valve) }),
  };
}

/** 検査を通った定義から、原子炉を作る。`ticksPerSecond` は 10 の倍数。変えるのは、刻みの誤差を確かめるテストだけ（ENG-05） */
export function compileBwr(definition: BwrDefinition, ticksPerSecond = TICKS_PER_SECOND): BwrPlant {
  const tickSeconds = tickLength(ticksPerSecond);
  const { core, rods, vessel, recirculation, turbine, trips, start } = definition;
  const power = core.power * MEGA;
  const pressure = vessel.pressure * MPA;
  const startPower = fromPercent(start.power);
  const bubbles: Bubbles = { exitQuality: fromPercent(core.exitQuality), slip: core.slip, delay: core.voidDelay, collapse: core.voidCollapse / MPA };
  const fuelResistance = (toKelvin(core.fuelTemperature) - boilingPoint(pressure)) / power;
  const steamCapacity = vessel.steam * STEAM_HEAT;
  // 始めの釣り合い。開き × 圧力 = 出力 × 定格の圧力 と、圧力の調整の式から求める（AD-45）
  const band = turbine.band * MPA;
  const closed = pressure - band;
  const valve = (Math.sqrt(closed * closed + 4 * band * startPower * pressure) - closed) / (2 * band);
  const startPressure = closed + band * valve;
  const plant = deepFreeze({
    type: 'bwr',
    definition,
    ticksPerSecond,
    tickSeconds,
    rated: { power, electric: turbine.electric * MEGA, pressure },
    kinetics: compileKinetics(core, startPower, tickSeconds),
    reactivity: { doppler: fromPcm(core.doppler), void: fromPcm(core.void) / fromPercent(1), rodWorth: fromPcm(rods.worth), rodRate: 1 / rods.strokeTime },
    bubbles,
    vessel: {
      fuelCapacity: core.fuelHeatCapacity * MEGA,
      fuelResistance,
      steamCapacity,
      waterCapacity: vessel.water * WATER_HEAT,
      mixing: steamCapacity / vessel.mixing,
      reliefFlow: power * fromPercent(vessel.reliefFlow),
      reliefOpen: vessel.reliefOpen * MPA,
      reliefFull: vessel.reliefFull * MPA,
    },
    turbine: { closed, band, valveDelay: turbine.valveDelay, valveRate: fromPercent(turbine.valveRate), valveMax: fromPercent(turbine.valveMax), bypass: power * fromPercent(turbine.bypass) },
    flowRate: fromPercent(recirculation.rate),
    trips: { power: fromPercent(trips.power), highPressure: trips.highPressure * MPA },
    slow: null,
    startup: null,
    rodControl: null,
    fuelLimit: toKelvin(core.fuelLimit),
    start: {
      power: startPower,
      rod: fromPercent(start.rod),
      autoScram: start.autoScram,
      fuel: boilingPoint(startPressure) + fuelResistance * power * startPower,
      void: balancedVoid(bubbles, startPower, 1, startPressure),
      pressure: startPressure,
      valve,
    },
    schedule: definition.schedule.map(({ at, set }) => ({ tick: tickAt(at, ticksPerSecond), change: compileChange(set) })),
  } satisfies BwrPlant);
  // 検査した範囲の定義では、起きない。起きたら、範囲か式の誤り
  const initial = initialState(plant);
  const problem = rangeEnd(plant, initial) ?? firstTrip(plant, initial, initial)?.reason;
  if (problem) throw new Error(`初めの状態が、範囲の端かスクラムの条件に当たる: ${problem}`);
  return plant;
}

/**
 * スクラムの後の反応度の、上の端の見積もり（PHY-23、P62。設計書 7.3）。
 * 棒が全部入り、燃料が範囲の端の圧力の沸点まで冷え、泡が全部つぶれたときの値。ボイド係数が正なら、泡の分は 0 とするので、上の端ではない。
 */
export function shutdownReactivity({ reactivity, start }: BwrPlant): number {
  const rods = reactivity.rodWorth * (rodShare(start.rod) - 1);
  const doppler = reactivity.doppler * (boilingPoint(DEPRESSURIZED) - start.fuel);
  return rods + doppler + Math.max(-reactivity.void * start.void, 0);
}
