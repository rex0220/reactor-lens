// 加圧水型の、状態と操作、範囲の端とスクラムの条件の判断（PHY-10・PHY-11・STP-07。設計書 3.4、AD-06・AD-17）
import { boilingPoint, HOT_POWER, PRESSURE_LIMIT, rodShare, VOLUME_LIMIT } from './constants';
import type { Change, Plant } from './definition/compile';
import { type ReactivityParts, reactivityParts, totalReactivity } from './kinetics';
import { type PressureState, steamVolume, waterVolume } from './pressurizer';
import type { RodControlState } from './rod-control';
import { type SlowState, slowReactivity } from './slow';
import { coreRise, heatFlows, type Thermal } from './thermal';

/** 操作の値（STP-07）。割合は、定格や全体を 1 とする */
export interface Controls {
  /** 制御棒の目標の挿入率（0〜1）。自動の調整にまかせるなら `null`（AD-56） */
  readonly rod: number | null;
  readonly pump: boolean;
  readonly pumpSpeed: number;
  /** 負荷の要求 */
  readonly load: number;
  readonly autoScram: boolean;
  /** ホウ素の目標の濃度（ppm）。計算しない実験では `null` */
  readonly boron: number | null;
}

export type TripReason = 'startup-power' | 'power' | 'high-pressure' | 'low-pressure' | 'low-flow';
export type ScramReason = TripReason | 'manual';

export interface Scram {
  readonly reason: ScramReason;
  /** 棒が落ち始めた時刻。始めからの刻みの数で、端数がある */
  readonly tick: number;
}

/** ある時刻の原子炉。書き換えない値で、中まで凍結して返す（ENG-03） */
export interface State extends Thermal, PressureState {
  readonly type: 'pwr';
  /** 始めからの刻みの数 */
  readonly tick: number;
  /** 核分裂の出力。定格を 1 とする */
  readonly neutron: number;
  /** 遅発中性子のもと（6 群）と、崩壊熱（9 群。崩壊熱を無しにすると空）。定格を 1 とする */
  readonly precursors: readonly number[];
  readonly decay: readonly number[];
  /** いまの制御棒の挿入率と、いまの負荷。操作の値を追いかける */
  readonly rod: number;
  readonly load: number;
  readonly scram: Scram | null;
  /** ヨウ素・キセノン・ホウ素の量。計算しない実験では `null`（DEF-09） */
  readonly slow: SlowState | null;
  /** 自動の調整が覚えている値。計算しない原子炉では `null`（AD-58） */
  readonly rodControl: RodControlState | null;
  /** 済んだ予定の操作の数 */
  readonly applied: number;
  readonly controls: Controls;
}

/** 釣り合った初めの状態（DEF-04）。遅発中性子と崩壊熱の群も、始めの出力に釣り合わせる */
export function initialState({ start, kinetics, rated, slow, rodControl }: Plant): State {
  const { power, load, rod, autoScram, fuel, water, steamSide, flow } = start;
  return Object.freeze({
    type: 'pwr',
    tick: 0,
    neutron: power,
    precursors: Object.freeze(kinetics.whole.groups.map(() => power)),
    decay: Object.freeze(kinetics.decayGroups.map(() => power)),
    fuel,
    water,
    steamSide,
    flow,
    pressure: rated.pressure,
    boilingPressure: rated.pressure,
    reliefOpen: false,
    rod,
    load,
    scram: null,
    slow: slow && slow.start, // 凍結してある
    rodControl: rodControl && Object.freeze({ usual: 0, way: 0 }),
    applied: 0,
    controls: Object.freeze({ rod: rodControl?.isOn ? null : rod, pump: true, pumpSpeed: 1, load, autoScram, boron: slow && slow.start.boron }),
  });
}

/** 操作を入れる。スクラムの後の制御棒とスクラムは、効かないので入れない（STP-08）。時間は進まない。 */
export function applyChange(state: State, { scram, rod, ...others }: Change): State {
  const moved = rod === undefined || state.scram ? {} : { rod };
  // 手で棒を動かすか、手でスクラムすると、自動の調整は、動かしていた向きを忘れる（設計書 9.5）
  const isStopped = scram === true || typeof moved.rod === 'number';
  return {
    ...state,
    scram: state.scram ?? (scram ? { reason: 'manual', tick: state.tick } : null),
    controls: { ...state.controls, ...others, ...moved },
    rodControl: state.rodControl && isStopped ? { ...state.rodControl, way: 0 } : state.rodControl,
  };
}

/** スクラムで棒が落ち始めてからの秒数。スクラムしていなければ `null` */
export const droppingFor = ({ tickSeconds }: Plant, { scram, tick }: State): number | null => scram && (tick - scram.tick) * tickSeconds;

/** いまの反応度の内訳（PHY-01） */
export const currentReactivity = (plant: Plant, state: State): ReactivityParts =>
  reactivityParts(plant, state.rod, droppingFor(plant, state), state.fuel, state.water, slowReactivity(plant, state.slow));

/**
 * 棒を全部抜いたときの反応度（PHY-16）。スクラムで落ちた棒も、抜いたものとする。
 * 0 以上なら、棒を抜けば臨界にできる。負なら、全部抜いても臨界に届かない。
 */
export function rodsOut({ reactivity }: Plant, parts: ReactivityParts): number {
  return totalReactivity({ ...parts, rods: reactivity.rodWorth * rodShare(reactivity.zeroRod) });
}

/** 起動の段。臨界の手前、臨界を越えた、熱が出ている（設計書 8.4） */
export type StartupStage = 'below' | 'rising' | 'hot';
/** 核分裂の出力（定格を 1 とする）と、反応度の合計で決まる段 */
export const stageAt = (neutron: number, reactivity: number): StartupStage => (neutron >= HOT_POWER ? 'hot' : reactivity < 0 ? 'below' : 'rising');
/** 起動の原子炉の、いまの段。起動の原子炉でなければ `null` */
export const stageOf = (plant: Plant, state: State): StartupStage | null => (plant.startup ? stageAt(state.neutron, totalReactivity(currentReactivity(plant, state))) : null);

/** 沸騰までの余裕（K）。圧力から求めた沸点と、炉心の出口の温度の差 */
export const boilingMargin = (plant: Plant, state: State): number =>
  boilingPoint(state.pressure) - state.water - coreRise(plant, heatFlows(plant, state, state.load).fuelToWater, state.flow) / 2;

export type RangeEnd = 'prompt' | 'boiling' | 'fuel' | 'pressure' | 'full' | 'empty';

/** 計算の範囲の端に届いているか（PHY-11）。届いていなければ `null`。2 つ以上なら、上のものを返す。 */
export function rangeEnd(plant: Plant, state: State): RangeEnd | null {
  if (totalReactivity(currentReactivity(plant, state)) >= plant.kinetics.delayedFraction) return 'prompt';
  if (boilingMargin(plant, state) <= 0) return 'boiling';
  if (state.fuel >= plant.fuelLimit) return 'fuel';
  if (state.pressure >= PRESSURE_LIMIT) return 'pressure';
  if (steamVolume(plant, state.water) <= VOLUME_LIMIT) return 'full';
  if (waterVolume(plant, state.water) <= VOLUME_LIMIT) return 'empty';
  return null;
}

type Watched = Pick<State, 'neutron' | 'pressure' | 'flow'>;
/** 自動スクラムの条件 1 つ。`excess` が 0 を超えたら働く */
export interface Trip<Reason, Reactor, Values> {
  readonly reason: Reason;
  readonly excess: (plant: Reactor, state: Values) => number;
}
/** 自動スクラムの条件（PHY-10・PHY-29）。同じ時刻に越えたら、上のものを理由にする */
const TRIPS: readonly Trip<TripReason, Plant, Watched>[] = [
  { reason: 'startup-power', excess: ({ trips }, { neutron }) => (trips.startupPower === null ? -1 : neutron - trips.startupPower) },
  { reason: 'power', excess: ({ trips }, { neutron }) => neutron - trips.power },
  { reason: 'high-pressure', excess: ({ trips }, { pressure }) => pressure - trips.highPressure },
  { reason: 'low-pressure', excess: ({ trips }, { pressure }) => trips.lowPressure - pressure },
  { reason: 'low-flow', excess: ({ trips }, { flow }) => trips.flow - flow },
];

/** `before` から `after` までの間で、いちばん早く越えた条件と、その時刻（初めを 0、終わりを 1 とする）。越えていなければ `null` */
export function earliest<Reason, Reactor, Values>(trips: readonly Trip<Reason, Reactor, Values>[], plant: Reactor, before: Values, after: Values): { reason: Reason; at: number } | null {
  let first: { reason: Reason; at: number } | null = null;
  for (const { reason, excess } of trips) {
    const [from, to] = [excess(plant, before), excess(plant, after)];
    // 初めから越えていれば、終わりに外れていても働く。自動スクラムを入れ直したときに起きる
    if (from <= 0 && to <= 0) continue;
    const at = from > 0 ? 0 : -from / (to - from);
    if (!first || at < first.at) first = { reason, at };
  }
  return first;
}
export const firstTrip = (plant: Plant, before: Watched, after: Watched): { reason: TripReason; at: number } | null => earliest(TRIPS, plant, before, after);
