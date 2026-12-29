// 沸騰水型の、状態と操作、範囲の端とスクラムの条件の判断（PHY-18・PHY-22・PHY-24・STP-15・STP-16。設計書 7.5）
import { rodShare } from '../constants';
import type { BwrChange, BwrPlant } from '../definition/bwr-compile';
import { earliest, type Trip } from '../state';
import { DEPRESSURIZED, SAFETY_PRESSURE } from './constants';
import type { Moving } from './vessel';

/** 操作の値（STP-15）。割合は、定格や全体を 1 とする */
export interface Controls {
  /** 制御棒の目標の挿入率（0〜1） */
  readonly rod: number;
  /** 再循環の流量の目標 */
  readonly flow: number;
  /** タービンの弁の開きの目標。`null` なら、圧力の調整にまかせる（AD-44） */
  readonly valve: number | null;
  readonly autoScram: boolean;
}

export type TripReason = 'power' | 'high-pressure';
export type ScramReason = TripReason | 'manual';

export interface Scram {
  readonly reason: ScramReason;
  /** 棒が動き始めた時刻。始めからの刻みの数で、端数がある */
  readonly tick: number;
}

/** ある時刻の原子炉。書き換えない値で、中まで凍結して返す（ENG-03） */
export interface State extends Moving {
  readonly type: 'bwr';
  readonly tick: number;
  /** 核分裂の出力。定格を 1 とする */
  readonly neutron: number;
  readonly precursors: readonly number[];
  readonly decay: readonly number[];
  /** 再循環の流量。定格を 1 とする */
  readonly flow: number;
  /** いまの制御棒の挿入率。スクラムで入っていく途中の位置も、ここに入る（AD-42） */
  readonly rod: number;
  readonly scram: Scram | null;
  readonly slow: null;
  readonly applied: number;
  readonly controls: Controls;
}

/** 釣り合った初めの状態（DEF-04） */
export function initialState({ start, kinetics }: BwrPlant): State {
  const { power, rod, autoScram, fuel, pressure, valve } = start;
  return Object.freeze({
    type: 'bwr',
    tick: 0,
    neutron: power,
    precursors: Object.freeze(kinetics.whole.groups.map(() => power)),
    decay: Object.freeze(kinetics.decayGroups.map(() => power)),
    fuel,
    void: start.void,
    flow: 1,
    pressure,
    boilingPressure: pressure,
    valve,
    rod,
    scram: null,
    slow: null,
    applied: 0,
    controls: Object.freeze({ rod, flow: 1, valve: null, autoScram }),
  });
}

/** スクラムしたときの、操作の値。棒は全部入れ、弁は圧力の調整に戻す（P49） */
export const scrammed = (controls: Controls): Controls => ({ ...controls, rod: 1, valve: null });

/** スクラムの後なので、効かない操作の項目（STP-16）。弁を圧力の調整に戻すのは、もう戻っているので数えない */
export const deadAfterScram = ({ rod, valve, scram }: BwrChange): ('rod' | 'valve' | 'scram')[] => [
  ...(rod === undefined ? [] : (['rod'] as const)),
  ...(valve === undefined || valve === null ? [] : (['valve'] as const)),
  ...(scram === undefined ? [] : (['scram'] as const)),
];

/** 操作を入れる。スクラムの後は、効かない項目を入れない。時間は進まない */
export function applyChange(state: State, { scram, rod, valve, ...others }: BwrChange): State {
  if (state.scram) return { ...state, controls: { ...state.controls, ...others } };
  if (scram) return { ...state, scram: { reason: 'manual', tick: state.tick }, controls: scrammed(state.controls) };
  return { ...state, controls: { ...state.controls, ...others, ...(rod === undefined ? {} : { rod }), ...(valve === undefined ? {} : { valve }) } };
}

/** 反応度の 3 つの内訳（PHY-18）。始めの釣り合いを 0 とする */
export interface ReactivityParts {
  readonly rods: number;
  readonly doppler: number;
  readonly void: number;
}

export const reactivityParts = ({ reactivity, start }: BwrPlant, rod: number, { fuel, void: bubbles }: Pick<Moving, 'fuel' | 'void'>): ReactivityParts => ({
  rods: reactivity.rodWorth * (rodShare(start.rod) - rodShare(rod)),
  doppler: reactivity.doppler * (fuel - start.fuel),
  void: reactivity.void * (bubbles - start.void),
});
export const totalReactivity = ({ rods, doppler, void: bubbles }: ReactivityParts): number => rods + doppler + bubbles;
/** いまの反応度の合計 */
export const currentReactivity = (plant: BwrPlant, state: State): number => totalReactivity(reactivityParts(plant, state.rod, state));

/** 逃がし弁が開いているか */
export const isRelieving = ({ vessel }: BwrPlant, { pressure }: Pick<State, 'pressure'>): boolean => pressure > vessel.reliefOpen;

/** 即発臨界、燃料の上限、圧力の上の端と下の端 */
export type RangeEnd = 'prompt' | 'fuel' | 'pressure' | 'depressurized';

/** 計算の範囲の端に届いているか（PHY-24）。届いていなければ `null`。2 つ以上なら、上のものを返す */
export function rangeEnd(plant: BwrPlant, state: State): RangeEnd | null {
  if (currentReactivity(plant, state) >= plant.kinetics.delayedFraction) return 'prompt';
  if (state.fuel >= plant.fuelLimit) return 'fuel';
  if (state.pressure >= SAFETY_PRESSURE) return 'pressure';
  if (state.pressure <= DEPRESSURIZED) return 'depressurized';
  return null;
}

type Watched = Pick<State, 'neutron' | 'pressure'>;
/** 自動スクラムの条件（PHY-22）。同じ時刻に越えたら、上のものを理由にする */
const TRIPS: readonly Trip<TripReason, BwrPlant, Watched>[] = [
  { reason: 'power', excess: ({ trips }, { neutron }) => neutron - trips.power },
  { reason: 'high-pressure', excess: ({ trips }, { pressure }) => pressure - trips.highPressure },
];
export const firstTrip = (plant: BwrPlant, before: Watched, after: Watched): { reason: TripReason; at: number } | null => earliest(TRIPS, plant, before, after);
/** もう越えている条件。無ければ `null` */
export const trippedAt = (plant: BwrPlant, state: Watched): TripReason | null => TRIPS.find(({ excess }) => excess(plant, state) > 0)?.reason ?? null;
