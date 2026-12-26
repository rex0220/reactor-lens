import { DECAY_GROUPS, type DecayGroup, NEUTRON_SOURCE, TICKS_PER_SECOND } from '../constants';
import { fromMicroseconds, fromPcm, fromPercent, MEGA, MPA, TENTHS, toKelvin } from '../units';
import type { ControlChange, PlantDefinition } from './types';

/** 定格で釣り合っているときの値 */
export interface Rated {
  /** 熱出力と発電（W） */
  readonly power: number;
  readonly electric: number;
  /** 燃料、1 次系の平均、2 次側の温度（K） */
  readonly fuel: number;
  readonly water: number;
  readonly steamSide: number;
  /** 炉心の出口と入口の温度の差（K） */
  readonly rise: number;
  /** 加圧器の圧力（Pa） */
  readonly pressure: number;
}

/** 中性子の計算（PHY-02・PHY-03）。中性子の量と出力は、定格を 1 とする */
export interface Kinetics {
  readonly delayedFraction: number;
  /** 中性子が次の世代を生むまでの時間（s） */
  readonly generationTime: number;
  /** 弱い中性子の源（1/s）と、始めの出力でそれを釣り合わせる反応度（設計書 3.3 の `ρ'` − `ρ`） */
  readonly source: number;
  readonly sourceBalance: number;
  /** 崩壊熱の群。崩壊熱を無しにすると空 */
  readonly decayGroups: readonly DecayGroup[];
  /** 核分裂の熱のうち、すぐに出る分の割合。残りが崩壊熱になる */
  readonly promptShare: number;
}

/** 反応度の内訳（PHY-01・PHY-06）。反応度は比 */
export interface Reactivity {
  /** 1 K あたり */
  readonly doppler: number;
  readonly moderator: number;
  /** 動かす棒の全体の効き目と、スクラムで入る反応度 */
  readonly rodWorth: number;
  readonly scramWorth: number;
  /** 棒を動かす速さ。端から端までを 1 とする（1/s） */
  readonly rodRate: number;
}

/** 熱の伝わり方（PHY-04）。熱容量は J/K、伝わりにくさは、定格の流量での値で K/W */
export interface Heat {
  readonly fuelCapacity: number;
  readonly waterCapacity: number;
  readonly steamSideCapacity: number;
  readonly fuelResistance: number;
  readonly steamResistance: number;
  /** 伝わりにくさのうち、流量で変わる分の割合 */
  readonly filmShare: number;
  readonly tubeShare: number;
}

/** 流量（PHY-09）。定格を 1 とする */
export interface Flow {
  /** ポンプを止めてから、流量が半分になるまでの時間（s） */
  readonly coastdown: number;
  readonly buoyancy: number;
}

/** 加圧器（PHY-05）。体積は m³、圧力は Pa、増減の速さは m³/s */
export interface Pressurizer {
  readonly water: number;
  readonly steam: number;
  /** 1 次系の水が 1 K 温まると増える体積（m³/K） */
  readonly expansion: number;
  readonly spray: number;
  readonly heater: number;
  readonly reliefFlow: number;
  readonly reliefOpen: number;
  readonly reliefClose: number;
}

/** タービンと 2 次系の弁（PHY-08） */
export interface Secondary {
  /** 負荷を変える速さ。定格を 1 とする（1/s） */
  readonly loadRate: number;
  /** 弁が開き始める温度（K）、1 K ごとに逃がす熱（W/K）、上限（W） */
  readonly dumpFrom: number;
  readonly dumpSlope: number;
  readonly dumpMax: number;
}

/** 自動スクラムの条件（PHY-10）。出力と流量は定格を 1 とし、圧力は Pa */
export interface Trips {
  readonly power: number;
  readonly highPressure: number;
  readonly lowPressure: number;
  readonly flow: number;
}

/** 操作の変更を、比に直したもの。書いてある項目だけを変える */
export type Change = ControlChange;

export interface Scheduled {
  /** 始めからの刻みの数 */
  readonly tick: number;
  readonly change: Change;
}

/** 検査を通った原子炉。中まで凍結してあり、動かしている間は変わらない（DEF-05）。値は SI 単位（ENG-06）。 */
export interface Plant {
  readonly definition: PlantDefinition;
  /** 1 秒の刻みの数 */
  readonly ticksPerSecond: number;
  readonly rated: Rated;
  readonly kinetics: Kinetics;
  readonly reactivity: Reactivity;
  readonly heat: Heat;
  readonly flow: Flow;
  readonly pressurizer: Pressurizer;
  readonly secondary: Secondary;
  readonly trips: Trips;
  /** 計算の範囲の端にする、燃料の温度（K） */
  readonly fuelLimit: number;
  readonly start: {
    /** 初めの出力（定格を 1 とする）と、制御棒の挿入率（0〜1） */
    readonly power: number;
    readonly rod: number;
    readonly autoScram: boolean;
  };
  readonly schedule: readonly Scheduled[];
}

/** 中の配列とオブジェクトまで凍結する。`Object.freeze` は、外側しか凍らせない（ENG-03） */
export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
}

/** 操作の % を、比に直す。 */
function compileChange(change: ControlChange): Change {
  const { rod, load, pumpSpeed, ...switches } = change;
  return {
    ...switches,
    ...(rod === undefined ? {} : { rod: fromPercent(rod) }),
    ...(load === undefined ? {} : { load: fromPercent(load) }),
    ...(pumpSpeed === undefined ? {} : { pumpSpeed: fromPercent(pumpSpeed) }),
  };
}

/**
 * 検査を通った定義を、SI 単位に直し、伝熱の係数を定格の釣り合いから求める（DEF-04）。
 * `ticksPerSecond` は 10 の倍数。変えるのは、刻みの誤差を確かめるテストだけ（ENG-05）。
 */
export function compilePlant(definition: PlantDefinition, ticksPerSecond = TICKS_PER_SECOND): Plant {
  if (!Number.isInteger(ticksPerSecond / TENTHS) || ticksPerSecond <= 0) throw new RangeError('1 秒の刻みの数は、10 の倍数にしてください');
  const { core, rods, primary, pressurizer, secondary, trips, start } = definition;
  const power = core.power * MEGA;
  const fuel = toKelvin(core.fuelTemperature);
  const water = toKelvin((primary.inlet + primary.outlet) / 2);
  const steamSide = toKelvin(secondary.temperature);
  const startPower = fromPercent(start.power);
  const generationTime = fromMicroseconds(core.generationTime);
  const decayGroups = core.decayHeat ? DECAY_GROUPS : [];
  return deepFreeze({
    definition,
    ticksPerSecond,
    rated: { power, electric: secondary.electric * MEGA, fuel, water, steamSide, rise: primary.outlet - primary.inlet, pressure: pressurizer.pressure * MPA },
    kinetics: {
      delayedFraction: fromPcm(core.delayedFraction),
      generationTime,
      source: NEUTRON_SOURCE,
      sourceBalance: (-NEUTRON_SOURCE * generationTime) / startPower,
      decayGroups: decayGroups.map((group) => ({ ...group })),
      promptShare: 1 - decayGroups.reduce((sum, { share }) => sum + share, 0),
    },
    reactivity: {
      doppler: fromPcm(core.doppler),
      moderator: fromPcm(core.moderator),
      rodWorth: fromPcm(rods.worth),
      scramWorth: fromPcm(rods.scramWorth),
      rodRate: 1 / rods.strokeTime,
    },
    heat: {
      fuelCapacity: core.fuelHeatCapacity * MEGA,
      waterCapacity: primary.heatCapacity * MEGA,
      steamSideCapacity: secondary.heatCapacity * MEGA,
      fuelResistance: (fuel - water) / power,
      steamResistance: (water - steamSide) / power,
      filmShare: core.filmShare,
      tubeShare: secondary.tubeShare,
    },
    flow: { coastdown: primary.coastdown, buoyancy: primary.buoyancy },
    pressurizer: {
      water: pressurizer.water,
      steam: pressurizer.steam,
      expansion: primary.expansion,
      spray: pressurizer.spray,
      heater: pressurizer.heater,
      reliefFlow: pressurizer.reliefFlow,
      reliefOpen: pressurizer.reliefOpen * MPA,
      reliefClose: pressurizer.reliefClose * MPA,
    },
    secondary: {
      loadRate: fromPercent(secondary.loadRate),
      dumpFrom: toKelvin(secondary.dumpFrom),
      dumpSlope: secondary.dumpSlope * MEGA,
      dumpMax: secondary.dumpMax * MEGA,
    },
    trips: { power: fromPercent(trips.power), highPressure: trips.highPressure * MPA, lowPressure: trips.lowPressure * MPA, flow: fromPercent(trips.flow) },
    fuelLimit: toKelvin(core.fuelLimit),
    start: { power: startPower, rod: fromPercent(start.rod), autoScram: start.autoScram },
    schedule: definition.schedule.map(({ at, set }) => ({ tick: Math.round(at * TENTHS) * (ticksPerSecond / TENTHS), change: compileChange(set) })),
  } satisfies Plant);
}
