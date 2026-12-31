import { AUTO_LOAD_RANGE, DECAY_GROUPS, type DecayGroup, DELAYED_GROUPS, NEUTRON_SOURCE, NO_LOAD_TEMPERATURE, rodShare, STARTUP_LOAD_LIMIT, TICKS_PER_SECOND } from '../constants';
import { balancedXenon, type SlowState } from '../slow';
import { firstTrip, initialState, rangeEnd } from '../state';
import { resistanceFactor, type Thermal } from '../thermal';
import { fromHours, fromMicroseconds, fromMinutes, fromPcm, fromPercent, MEGA, MPA, TENTHS, toKelvin } from '../units';
import type { Range } from './shape';
import type { BoronDefinition, ControlChange, CoreDefinition, PlantDefinition, RodControlDefinition, SecondaryDefinition, XenonDefinition } from './types';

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

/** 中性子の式を、陰的オイラー法で 1 回進めるための係数（AD-02）。幅ごとに作る */
export interface ImplicitStep {
  /** 幅を、中性子の世代の時間で割った値 */
  readonly gain: number;
  /** 源から、この幅の間に入る中性子 */
  readonly supply: number;
  /** この幅の間にできた遅発中性子のもとが、すぐ返す分。反応度に足す */
  readonly returned: number;
  /** 遅発中性子の群ごとの、もとに入る割合、幅の後に残る割合、もとから出る中性子の割合 */
  readonly groups: readonly { readonly gain: number; readonly keep: number; readonly emission: number }[];
}

/** 中性子の計算（PHY-02・PHY-03）。中性子の量と出力は、定格を 1 とする */
export interface Kinetics {
  readonly delayedFraction: number;
  /** 中性子が次の世代を生むまでの時間（s） */
  readonly generationTime: number;
  /** 弱い中性子の源（1/s）と、始めの出力でそれを釣り合わせる反応度（設計書 3.3 の `ρ'` − `ρ`）。起動では、源を打ち消さないので 0（AD-50） */
  readonly source: number;
  readonly sourceBalance: number;
  /** 1 刻みと、その半分 */
  readonly whole: ImplicitStep;
  readonly half: ImplicitStep;
  /** 崩壊熱の群と、1 刻みの後に残る割合。崩壊熱を無しにすると空 */
  readonly decayGroups: readonly (DecayGroup & { readonly keep: number })[];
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
  /** 棒の分を 0 とする位置（挿入率）。ふつうは始めの位置で、起動では、始めの温度で臨界になる位置（PHY-27） */
  readonly zeroRod: number;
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
  /** 起動のときの、出力の条件（PHY-29）。起動の原子炉でなければ `null` */
  readonly startupPower: number | null;
  readonly highPressure: number;
  readonly lowPressure: number;
  readonly flow: number;
}

/** ホウ素の濃度を変えるときに、入れ替わる水 */
export interface Exchange {
  /** 入れる水の濃度（ppm） */
  readonly supply: number;
  /** 1 刻みの後に残る、もとの水の割合 */
  readonly keep: number;
}

/** 何時間もかけて変わる量（PHY-12〜PHY-14。設計書 6.4）。反応度は比、濃度は ppm、速さは 1/s */
export interface Slow {
  /** 定格で釣り合ったキセノンの効き目 */
  readonly xenonWorth: number;
  /** キセノンが自然に減る速さと、定格で中性子を吸って減る速さ */
  readonly xenonDecay: number;
  readonly burnup: number;
  /** キセノンのもとのうち、ヨウ素からできる分の割合。残りは、核分裂から直接できる */
  readonly iodineShare: number;
  /** 1 刻みの後に残る、ヨウ素の割合 */
  readonly iodineKeep: number;
  /** 1 ppm あたり */
  readonly boronWorth: number;
  readonly dilution: Exchange;
  readonly boration: Exchange;
  /** 始めの量。反応度は、ここからの変化で表す。ヨウ素とキセノンは、始めの出力で釣り合った量（DEF-10） */
  readonly start: SlowState;
}

/** 制御棒の自動の調整（PHY-31・PHY-32。設計書 9.4）。温度の差は K、食い違いと負荷は定格を 1 とする比 */
export interface RodControl {
  /** 目標の温度の式。負荷 0 での温度（K）と、負荷 0 から定格までの差（K） */
  readonly noLoad: number;
  readonly slope: number;
  /** 動き出す差、止まる差、遅い速さの上の端、いちばん速くなる差（K） */
  readonly start: number;
  readonly stop: number;
  readonly slowTo: number;
  readonly fastFrom: number;
  /** いちばん遅い速さ（1/s）。いちばん速い速さは、手で動かすときと同じ（`rodRate`） */
  readonly slowRate: number;
  /** 食い違いの、変わった分を温度に直す強さ（K）。境（`knee`）までと、超えた分 */
  readonly gain: number;
  readonly gainOver: number;
  readonly knee: number;
  /** 負荷による倍率の、下の端 */
  readonly floor: number;
  /** ならした食い違いが、1 刻みの後に残る割合 */
  readonly keep: number;
  /** かけられる負荷 */
  readonly load: Range;
  /** 入れて始めるか */
  readonly isOn: boolean;
}

/** 操作の変更を、比に直したもの。書いてある項目だけを変える。ホウ素の濃度は ppm のまま */
export type Change = ControlChange;

export interface Scheduled {
  /** 始めからの刻みの数 */
  readonly tick: number;
  readonly change: Change;
}

/** 検査を通った、加圧水型の原子炉。中まで凍結してあり、動かしている間は変わらない（DEF-05）。値は SI 単位（ENG-06）。 */
export interface Plant {
  readonly type: 'pwr';
  readonly definition: PlantDefinition;
  /** 1 秒の刻みの数と、1 刻みの長さ（s） */
  readonly ticksPerSecond: number;
  readonly tickSeconds: number;
  readonly rated: Rated;
  readonly kinetics: Kinetics;
  readonly reactivity: Reactivity;
  readonly heat: Heat;
  readonly flow: Flow;
  readonly pressurizer: Pressurizer;
  readonly secondary: Secondary;
  readonly trips: Trips;
  /** キセノンとホウ素。計算しない実験では `null`（DEF-09） */
  readonly slow: Slow | null;
  /** 止まっている状態から始める原子炉（起動の原子炉。DEF-15）だけの値。ほかは `null`。`loadMax` は、かけられる負荷の上の端（定格を 1 とする） */
  readonly startup: { readonly loadMax: number } | null;
  /** 制御棒の自動の調整。計算しない原子炉では `null`（DEF-17） */
  readonly rodControl: RodControl | null;
  /** 計算の範囲の端にする、燃料の温度（K） */
  readonly fuelLimit: number;
  /** 釣り合った初めの状態（DEF-04）。3 つの温度と流量は、`power` に合わせて求める */
  readonly start: Thermal & {
    /** 初めの核分裂の出力（定格を 1 とする）と、制御棒の挿入率（0〜1）。起動では、源と釣り合う量（設計書 8.4） */
    readonly power: number;
    readonly rod: number;
    /** 初めの負荷 */
    readonly load: number;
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
    ...(rod === undefined ? {} : { rod: rod === null ? null : fromPercent(rod) }), // `fromPercent(null)` は 0 になり、全部抜く操作に変わってしまう
    ...(load === undefined ? {} : { load: fromPercent(load) }),
    ...(pumpSpeed === undefined ? {} : { pumpSpeed: fromPercent(pumpSpeed) }),
  };
}

function implicitStep(seconds: number, delayedFraction: number, generationTime: number): ImplicitStep {
  const groups = DELAYED_GROUPS.map(({ share, decay }) => {
    const gain = decay * seconds;
    const keep = 1 / (1 + gain);
    return { gain, keep, emission: share * delayedFraction * keep };
  });
  return { gain: seconds / generationTime, supply: seconds * NEUTRON_SOURCE, returned: groups.reduce((sum, { gain, emission }) => sum + gain * emission, 0), groups };
}

/** 1 刻みの長さ（s）。1 秒の刻みの数は、予定の操作の時刻（0.1 秒の倍数）が、刻みに合う数だけ */
export function tickLength(ticksPerSecond: number): number {
  if (!Number.isInteger(ticksPerSecond / TENTHS) || ticksPerSecond <= 0) throw new RangeError('1 秒の刻みの数は、10 の倍数にしてください');
  return 1 / ticksPerSecond;
}

/** 予定の操作の時刻を、始めからの刻みの数に直す */
export const tickAt = (seconds: number, ticksPerSecond: number): number => Math.round(seconds * TENTHS) * (ticksPerSecond / TENTHS);

/** 中性子と崩壊熱の係数。どちらの炉型も、同じものを使う（AD-38）。`balancedAt` は、源を打ち消す出力で、`null` なら打ち消さない（AD-50） */
export function compileKinetics(core: Pick<CoreDefinition, 'delayedFraction' | 'generationTime' | 'decayHeat'>, balancedAt: number | null, tickSeconds: number): Kinetics {
  const generationTime = fromMicroseconds(core.generationTime);
  const delayedFraction = fromPcm(core.delayedFraction);
  const decayGroups = core.decayHeat ? DECAY_GROUPS : [];
  return {
    delayedFraction,
    generationTime,
    source: NEUTRON_SOURCE,
    sourceBalance: balancedAt === null ? 0 : (-NEUTRON_SOURCE * generationTime) / balancedAt,
    whole: implicitStep(tickSeconds, delayedFraction, generationTime),
    half: implicitStep(tickSeconds / 2, delayedFraction, generationTime),
    decayGroups: decayGroups.map((group) => ({ ...group, keep: Math.exp(-tickSeconds / group.timeConstant) })),
    promptShare: 1 - decayGroups.reduce((sum, { share }) => sum + share, 0),
  };
}

/** 出力 `power`（定格を 1 とする）で釣り合う、流量と 3 つの温度（設計書 3.3 の「始め方」） */
function balance(power: number, rated: Rated, heat: Heat, { buoyancy }: Flow): Thermal {
  // 浮く力は出力と流量で決まるので、流量は繰り返して求める。1 回ごとに、ずれは 100 分の 1 より小さくなる
  let flow = 1;
  for (let i = 0; i < 10; i += 1) flow = Math.sqrt(1 - buoyancy + (buoyancy * power) / flow);
  const water = NO_LOAD_TEMPERATURE + (rated.water - NO_LOAD_TEMPERATURE) * power;
  return {
    fuel: water + power * rated.power * heat.fuelResistance * resistanceFactor(heat.filmShare, flow),
    water,
    steamSide: water - power * rated.power * heat.steamResistance * resistanceFactor(heat.tubeShare, flow),
    flow,
  };
}

/** 半減期（時間）から、自然に減る速さ（1/s）を求める */
const decayRate = (halfLife: number): number => Math.LN2 / fromHours(halfLife);

function compileSlow(xenon: XenonDefinition, boron: BoronDefinition, startPower: number, tickSeconds: number): Slow {
  const xenonDecay = decayRate(xenon.xenonHalfLife);
  const burnup = xenon.burnup * xenonDecay;
  const exchange = (percentPerHour: number, supply: number): Exchange => ({ supply, keep: Math.exp((-fromPercent(percentPerHour) / fromHours(1)) * tickSeconds) });
  return {
    xenonWorth: fromPcm(xenon.worth),
    xenonDecay,
    burnup,
    iodineShare: xenon.iodineYield / (xenon.iodineYield + xenon.xenonYield),
    iodineKeep: Math.exp(-decayRate(xenon.iodineHalfLife) * tickSeconds),
    boronWorth: fromPcm(boron.worth),
    dilution: exchange(boron.dilution, 0), // 真水
    boration: exchange(boron.boration, boron.supply),
    start: { iodine: startPower, xenon: balancedXenon({ xenonDecay, burnup }, startPower), boron: boron.start },
  };
}

/** 負荷を変える速さ（1/s）。検査を通った定義には、どちらか片方だけがある */
const loadRateOf = ({ loadRate, loadRamp = 0 }: SecondaryDefinition): number => (loadRate === undefined ? fromPercent(loadRamp) / fromMinutes(1) : fromPercent(loadRate));

/** `fullLoad` は、定格での 1 次系の平均の温度（K） */
function compileRodControl(definition: RodControlDefinition, fullLoad: number, rodRate: number, tickSeconds: number, isOn: boolean): RodControl {
  const { start, stop, slowTo, fastFrom, slowest, fastest, gain, gainOver, knee, floor, lag } = definition;
  return {
    noLoad: NO_LOAD_TEMPERATURE,
    slope: fullLoad - NO_LOAD_TEMPERATURE,
    start,
    stop,
    slowTo,
    fastFrom,
    slowRate: (rodRate * slowest) / fastest,
    gain: gain * 100, // 1% あたりから、定格あたりへ
    gainOver: gainOver * 100,
    knee: fromPercent(knee),
    floor: fromPercent(floor),
    keep: Math.exp(-tickSeconds / lag),
    load: { min: fromPercent(AUTO_LOAD_RANGE.min), max: fromPercent(AUTO_LOAD_RANGE.max) },
    isOn,
  };
}

/**
 * 検査を通った定義を、SI 単位に直し、伝熱の係数を定格の釣り合いから、初めの状態を始めの出力の釣り合いから求める（DEF-04）。
 * `ticksPerSecond` は 10 の倍数。変えるのは、刻みの誤差を確かめるテストだけ（ENG-05）。
 */
export function compilePlant(definition: PlantDefinition, ticksPerSecond = TICKS_PER_SECOND): Plant {
  const tickSeconds = tickLength(ticksPerSecond);
  const { core, rods, primary, pressurizer, secondary, trips, xenon, boron, rodControl, start } = definition;
  const power = core.power * MEGA;
  const fuel = toKelvin(core.fuelTemperature);
  const water = toKelvin((primary.inlet + primary.outlet) / 2);
  const steamSide = toKelvin(secondary.temperature);
  const isStartup = 'critical' in start;
  const [rodWorth, rod, zeroRod] = [fromPcm(rods.worth), fromPercent(start.rod), fromPercent(isStartup ? start.critical : start.rod)];
  // 起動では、棒が全部入ったときの反応度で、源と釣り合う量から始める
  const startPower = isStartup ? (NEUTRON_SOURCE * fromMicroseconds(core.generationTime)) / (rodWorth * (rodShare(rod) - rodShare(zeroRod))) : fromPercent(start.power);
  const rated: Rated = { power, electric: secondary.electric * MEGA, fuel, water, steamSide, rise: primary.outlet - primary.inlet, pressure: pressurizer.pressure * MPA };
  const heat: Heat = {
    fuelCapacity: core.fuelHeatCapacity * MEGA,
    waterCapacity: primary.heatCapacity * MEGA,
    steamSideCapacity: secondary.heatCapacity * MEGA,
    fuelResistance: (fuel - water) / power,
    steamResistance: (water - steamSide) / power,
    filmShare: core.filmShare,
    tubeShare: secondary.tubeShare,
  };
  const rodRate = 1 / rods.strokeTime;
  const flow: Flow = { coastdown: primary.coastdown, buoyancy: primary.buoyancy };
  const plant = deepFreeze({
    type: 'pwr',
    definition,
    ticksPerSecond,
    tickSeconds,
    rated,
    kinetics: compileKinetics(core, isStartup ? null : startPower, tickSeconds),
    reactivity: {
      doppler: fromPcm(core.doppler),
      moderator: fromPcm(core.moderator),
      rodWorth,
      scramWorth: fromPcm(rods.scramWorth),
      zeroRod,
      rodRate,
    },
    heat,
    flow,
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
      loadRate: loadRateOf(secondary),
      dumpFrom: toKelvin(secondary.dumpFrom),
      dumpSlope: secondary.dumpSlope * MEGA,
      dumpMax: secondary.dumpMax * MEGA,
    },
    trips: {
      power: fromPercent(trips.power),
      startupPower: trips.startupPower === undefined ? null : fromPercent(trips.startupPower),
      highPressure: trips.highPressure * MPA,
      lowPressure: trips.lowPressure * MPA,
      flow: fromPercent(trips.flow),
    },
    slow: xenon && boron ? compileSlow(xenon, boron, startPower, tickSeconds) : null,
    startup: isStartup ? { loadMax: fromPercent(STARTUP_LOAD_LIMIT) } : null,
    rodControl: rodControl && !isStartup ? compileRodControl(rodControl, water, rodRate, tickSeconds, start.rodAuto === true) : null,
    fuelLimit: toKelvin(core.fuelLimit),
    start: { ...balance(startPower, rated, heat, flow), power: startPower, rod, load: isStartup ? 0 : startPower, autoScram: start.autoScram },
    schedule: definition.schedule.map(({ at, set }) => ({ tick: tickAt(at, ticksPerSecond), change: compileChange(set) })),
  } satisfies Plant);
  // 検査した範囲の定義では、起きない（設計書 3.2）。起きたら、範囲か式の誤り
  const initial = initialState(plant);
  const problem = rangeEnd(plant, initial) ?? firstTrip(plant, initial, initial)?.reason;
  if (problem) throw new Error(`初めの状態が、範囲の端かスクラムの条件に当たる: ${problem}`);
  return plant;
}
