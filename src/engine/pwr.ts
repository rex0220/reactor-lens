// 加圧水型の計算の、まとまり（設計書 7.3）。式は、thermal.ts・pressurizer.ts・slow.ts・state.ts・tick.ts・inspect.ts にある
import { PRESSURE_LIMIT, VOLUME_LIMIT } from './constants';
import type { Change, Plant } from './definition/compile';
import { BORON_RANGE, CONTROL_RANGES, loadRangeOf } from './definition/ranges';
import { fieldsOf, isPositive, isSwitch, isTemperature, isWithin, near, similarAll } from './fields';
import { inspect } from './inspect';
import { type ReactivityParts, thermalPower, totalReactivity } from './kinetics';
import { steamVolume, waterVolume } from './pressurizer';
import type { Common, Fields, Ledger, Reactor, Restorer, Tolerance } from './reactor';
import { readRodControl, type RodControlReadings, type RodControlState, type Way } from './rod-control';
import type { SlowState } from './slow';
import { applyChange, boilingMargin, type Controls, currentReactivity, initialState, type RangeEnd, rangeEnd, rodsOut, type ScramReason, stageOf, type State } from './state';
import { advanceTick, type Heats } from './tick';
import { fromPcm, fromPercent, MPA } from './units';

/** 1 区間のエネルギーの収支（J） */
export interface Energy extends Heats {
  /** 燃料・1 次系・2 次側にたまった熱の増減 */
  readonly fuel: number;
  readonly water: number;
  readonly steamSide: number;
  /** 出た熱（核分裂と崩壊熱）から、出ていった熱（タービンと弁）と、たまった熱を引いた残り */
  readonly residual: number;
}

function openLedger({ heat }: Plant): Ledger<'pwr'> {
  let [fission, decay, turbine, dump] = [0, 0, 0, 0];
  return {
    add(heats) {
      fission += heats.fission;
      decay += heats.decay;
      turbine += heats.turbine;
      dump += heats.dump;
    },
    close(from, to) {
      const fuel = heat.fuelCapacity * (to.fuel - from.fuel);
      const water = heat.waterCapacity * (to.water - from.water);
      const steamSide = heat.steamSideCapacity * (to.steamSide - from.steamSide);
      const residual = fission + decay - turbine - dump - fuel - water - steamSide;
      return { fission, decay, turbine, dump, fuel, water, steamSide, residual };
    },
  };
}

/** 1 刻みごとに見る値（設計書 5.3 の 2、AD-29）。使い捨ての値で、書き換えても計算には戻らない */
export interface Glance {
  readonly tick: number;
  /** 熱出力（W） */
  readonly power: number;
  /** 核分裂の出力。定格を 1 とする */
  readonly neutron: number;
  readonly reactivity: ReactivityParts & { readonly total: number };
  /** 反応度の内訳のわけになる値。燃料と 1 次系の温度（K）、制御棒の位置、キセノンの量とホウ素の濃度 */
  readonly fuel: number;
  readonly water: number;
  readonly rod: number;
  readonly slow: SlowState | null;
  /** 自動の調整の、いまの値。計算しない原子炉では `null` */
  readonly rodControl: RodControlReadings | null;
}

/** 計算中の状態は凍結していないので、中の `slow` は写しを渡す（2C-01） */
const glanceAt = (plant: Plant, state: State): Glance => {
  const parts = currentReactivity(plant, state);
  const { tick, neutron, decay, fuel, water, rod, slow } = state;
  return { tick, power: plant.rated.power * thermalPower(plant.kinetics, neutron, decay), neutron, reactivity: { ...parts, total: totalReactivity(parts) }, fuel, water, rod, slow: slow && { ...slow }, rodControl: readRodControl(plant, state) };
};

/** 操作の項目ごとの、受け付ける値。数の範囲は、定義の予定の操作と同じで、割合は比、ホウ素の濃度は ppm で渡す */
const accepts: { readonly [K in keyof Change]-?: (value: unknown) => boolean } = {
  rod: (value) => value === null || isRod(value), // `null` を使える原子炉かは、`misuseOf()` で調べる
  pumpSpeed: isShare('pumpSpeed'),
  load: isShare('load'),
  boron: isConcentration,
  pump: isSwitch,
  autoScram: isSwitch,
  scram: (value) => value === true,
};
function isRod(value: unknown): value is number {
  return isShare('rod')(value);
}
/** 操作の範囲の中の比か */
function isShare(name: keyof typeof CONTROL_RANGES) {
  const { min, max } = CONTROL_RANGES[name];
  return (value: unknown): value is number => isWithin(value, fromPercent(min), fromPercent(max));
}
/** ホウ素の濃度か。上下の端を含む */
function isConcentration(value: unknown): value is number {
  return isWithin(value, BORON_RANGE.min, BORON_RANGE.max);
}

/** 核分裂の出力と、遅発中性子・崩壊熱の群の、上の端。起動では、係数を 0 に近くして棒を全部抜くと、一瞬だけ、定格の 100 倍を超える（設計書 8.6） */
const REASONS = ['power', 'high-pressure', 'low-pressure', 'low-flow', 'manual'] satisfies ScramReason[];
const LIMITS = { neutron: 10, group: 10, reasons: REASONS };
/** 係数がどちらも 0 だと、温度のずれを戻す働きが無く、最後の桁の違いが、1 時間で 10⁻⁸ ℃ を超えて育つ（AD-61・P110） */
const AUTO_LIMITS = { ...LIMITS, temperature: 1e-6 };
const STARTUP_LIMITS = { neutron: 1000, group: 100, reasons: ['startup-power', ...REASONS] satisfies ScramReason[] };

/** 範囲の端から行き過ぎてよい幅と、いまの行き過ぎ。1 刻みで動いた最大の、10 倍ほど（付録 D.1）。起動だけ違う幅は、最後に書く（設計書 8.6） */
const OVERSHOOT: Readonly<Record<RangeEnd, readonly [room: number, amount: (plant: Plant, state: State) => number, startupRoom?: number]>> = {
  prompt: [fromPcm(5), (plant, state) => totalReactivity(currentReactivity(plant, state)) - plant.kinetics.delayedFraction],
  boiling: [2, (plant, state) => -boilingMargin(plant, state), 10],
  fuel: [5, ({ fuelLimit }, { fuel }) => fuel - fuelLimit],
  pressure: [0.05 * MPA, (_, { pressure }) => pressure - PRESSURE_LIMIT],
  full: [0.1, (plant, { water }) => VOLUME_LIMIT - steamVolume(plant, water)],
  empty: [0.1, (plant, { water }) => VOLUME_LIMIT - waterVolume(plant, water)],
};

/** その原子炉で、かけられる負荷か（STP-17・STP-19） */
const isLoad = (plant: Plant, value: unknown): value is number => isWithin(value, loadRangeOf(plant).min, loadRangeOf(plant).max);
/** その原子炉で使える、制御棒の目標か。自動の調整にまかせられるのは、それを計算する原子炉だけ */
const isRodGoal = ({ rodControl }: Plant, value: unknown): value is number | null => (value === null ? rodControl !== null : isRod(value));

function readControls(plant: Plant, value: unknown): Controls | null {
  const { rod, pump, pumpSpeed, load, autoScram, boron = null } = fieldsOf(value);
  if (plant.slow ? !isConcentration(boron) : boron !== null) return null;
  if (!isRodGoal(plant, rod) || !isSwitch(pump) || !isShare('pumpSpeed')(pumpSpeed) || !isLoad(plant, load) || !isSwitch(autoScram)) return null;
  return { rod, pump, pumpSpeed, load, autoScram, boron: boron as number | null };
}

/** ヨウ素・キセノン・ホウ素の量。計算する実験に無いか、計算しない実験にあれば `undefined` */
function readSlow({ slow }: Plant, value: unknown = null): SlowState | null | undefined {
  if (!slow) return value === null ? null : undefined;
  const { iodine, xenon, boron } = fieldsOf(value);
  return isPositive(iodine, 10) && isPositive(xenon, 10) && isConcentration(boron) ? { iodine, xenon, boron } : undefined;
}

const isWay = (value: unknown): value is Way => value === -1 || value === 0 || value === 1;
/** 自動の調整が覚えている値。計算しない実験にあるか、値が外れていれば `undefined`。`way` が 0 でないのは、自動の調整が動かしている間だけ */
function readRodControlState({ rodControl }: Plant, value: unknown = null, isDriving: boolean): RodControlState | null | undefined {
  if (!rodControl) return value === null ? null : undefined;
  const { usual, way } = fieldsOf(value);
  return isWithin(usual, -LIMITS.neutron, LIMITS.neutron) && isWay(way) && (isDriving || way === 0) ? { usual, way } : undefined;
}
const isRodControlNear = (a: RodControlState | null, b: RodControlState | null, share: number): boolean => a?.way === b?.way && near(a?.usual ?? 0, b?.usual ?? 0, share);

const amountsIn = ({ slow }: State): readonly number[] => (slow ? [slow.iodine, slow.xenon, slow.boron] : []);

const restorer: Restorer<'pwr'> = {
  limitsOf: ({ startup, rodControl }) => (startup ? STARTUP_LIMITS : rodControl ? AUTO_LIMITS : LIMITS),
  read(plant, given: Fields, { tick, neutron, precursors, decay, scram, applied }: Common<'pwr'>): State | null {
    const { fuel, water, steamSide, flow, pressure, boilingPressure, reliefOpen, rod, load } = given;
    const controls = readControls(plant, given.controls);
    const slow = readSlow(plant, given.slow);
    if (!controls || slow === undefined) return null;
    const rodControl = readRodControlState(plant, given.rodControl, controls.rod === null && scram === null);
    if (rodControl === undefined) return null;
    if (!isTemperature(fuel) || !isTemperature(water) || !isTemperature(steamSide) || !isPositive(flow, 2)) return null;
    if (!isWithin(pressure, MPA, 20 * MPA) || !isPositive(boilingPressure, pressure)) return null;
    const { pressurizer } = plant;
    if (!isSwitch(reliefOpen) || (reliefOpen ? pressure < pressurizer.reliefClose : pressure > pressurizer.reliefOpen)) return null;
    // スクラムの後は、タービンの弁が閉じるので、いまの負荷は、かけられる負荷の下の端より低くなる
    const { min, max } = loadRangeOf(plant);
    if (!isWithin(rod, 0, 1) || !isWithin(load, scram ? 0 : min, max)) return null;
    return { type: 'pwr', tick, neutron, precursors, decay, fuel, water, steamSide, flow, pressure, boilingPressure, reliefOpen, rod, load, scram, slow, rodControl, applied, controls };
  },
  isWithinReach: (plant, state) => Object.values(OVERSHOOT).every(([room, amount, startupRoom = room]) => amount(plant, state) <= (plant.startup ? startupRoom : room)),
  isNear(a, b, { temperature, share, relative }: Tolerance) {
    return (
      a.reliefOpen === b.reliefOpen &&
      near(a.water, b.water, temperature) &&
      near(a.steamSide, b.steamSide, temperature) &&
      near(a.load, b.load, share) &&
      isRodControlNear(a.rodControl, b.rodControl, share) &&
      similarAll(amountsIn(a), amountsIn(b), relative)
    );
  },
  sidesOf: (plant, state) => [
    rangeEnd(plant, state),
    // 棒が着いたか。自動の調整では、端にいるか。境の数は、どちらも同じにする
    ...(state.controls.rod === null ? [state.rod === 0, state.rod === 1] : [Math.sign(state.rod - state.controls.rod), null]),
    ...(state.slow && state.controls.boron !== null ? [Math.sign(state.slow.boron - state.controls.boron), rodsOut(plant, currentReactivity(plant, state)) >= 0] : []),
    ...(plant.startup ? [stageOf(plant, state)] : []), // 「臨界に届いた」が、もう起きたか
  ],
};

export const PWR: Reactor<'pwr'> = {
  initialState,
  applyChange,
  skippedIn: (change) => (['rod', 'scram'] as const).filter((name) => change[name] !== undefined),
  rangeEnd,
  advanceTick,
  inspect,
  glanceAt,
  openLedger,
  accepts,
  misuseOf(plant, { rod, boron, load }) {
    if (rod !== undefined && !isRodGoal(plant, rod)) return '自動の調整を計算しない実験では、制御棒を自動にできません';
    if (boron !== undefined && plant.slow === null) return 'ホウ素を計算しない実験では、ホウ素を変えられません';
    return load !== undefined && !isLoad(plant, load) ? `この実験では、負荷 ${load} は使えません` : null;
  },
  isRefused: ({ rod }) => rod !== undefined,
  restorer,
};
