// 1 区間の計算と、エネルギーの収支（STP-01・STP-02・PHY-07・ENG-08。設計書 3.5・5.3、AD-14・AD-15・AD-23）
import { deepFreeze, type Plant } from './definition/compile';
import { type ReactivityParts, thermalPower, totalReactivity } from './kinetics';
import type { SlowState } from './slow';
import { applyChange, currentReactivity, type RangeEnd, rangeEnd, type State } from './state';
import { advanceTick, type Failure, type Heats, type PlantEvent } from './tick';
import { TENTHS } from './units';

/** 1 区間の長さ（s）。その倍数の時刻が、目盛りになる */
export const SECTION_LENGTHS = [0.1, 1, 60, 600, 3600] as const;
export type SectionLength = (typeof SECTION_LENGTHS)[number];

/** 1 区間のエネルギーの収支（J） */
export interface Energy extends Heats {
  /** 燃料・1 次系・2 次側にたまった熱の増減 */
  readonly fuel: number;
  readonly water: number;
  readonly steamSide: number;
  /** 出た熱（核分裂と崩壊熱）から、出ていった熱（タービンと弁）と、たまった熱を引いた残り */
  readonly residual: number;
}

export type Advance =
  | { readonly kind: 'advanced'; readonly state: State; readonly events: readonly PlantEvent[]; readonly energy: Energy }
  /** 初めから、範囲の端にいる */
  | { readonly kind: 'at-end'; readonly reason: RangeEnd }
  | { readonly kind: 'cannot-compute'; readonly reason: Failure };

/** 大きなできごと。区間は、ここで終わる（STP-02） */
export const isMajor = ({ kind }: PlantEvent): boolean => kind === 'scram' || kind === 'relief-open' || kind === 'rods-out' || kind === 'range-end';

/** 時刻が来ている予定の操作を入れる（AD-15）。スクラムの後で入れなかった項目も、できごとに書く（STP-08）。 */
export function applySchedule({ schedule }: Plant, state: State): { state: State; events: PlantEvent[] } {
  const due = schedule[state.applied];
  if (!due || due.tick > state.tick) return { state, events: [] };
  const { change } = due;
  const { tick, scram } = state;
  const events: PlantEvent[] = [{ kind: 'scheduled', tick, change, skipped: scram ? (['rod', 'scram'] as const).filter((name) => change[name] !== undefined) : [] }];
  if (change.scram && !scram) events.push({ kind: 'scram', tick, reason: 'manual' });
  return { state: { ...applyChange(state, change), applied: state.applied + 1 }, events };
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
}

/** 計算の途中を見る関数。同じ刻みでは、`onTick` を先に呼ぶ */
export interface Watcher {
  /** 区間の初め（予定の操作を入れた後）と、すべての刻み */
  readonly onTick?: (glance: Glance) => void;
  /** 区間の初め、0.1 秒の目盛り、終わりの、凍結した状態。0.1 秒の区間では、すべての刻み */
  readonly onState?: (state: State) => void;
}

/** 計算中の状態は凍結していないので、中の `slow` は写しを渡す（2C-01） */
const glanceAt = (plant: Plant, state: State): Glance => {
  const parts = currentReactivity(plant, state);
  const { tick, neutron, decay, fuel, water, rod, slow } = state;
  return { tick, power: plant.rated.power * thermalPower(plant.kinetics, neutron, decay), neutron, reactivity: { ...parts, total: totalReactivity(parts) }, fuel, water, rod, slow: slow && { ...slow } };
};

/** 途中で区切れる、1 区間の計算（ENG-08、AD-23） */
export interface SectionRun {
  /** 刻みを `ticks` 個まで進める。省けば、終わりまで。終われば `advance()` と同じ結果を、まだなら `null` を返す */
  next(ticks?: number): Advance | null;
}

/** `tick` より後の、最初の目盛り */
export const markAfter = ({ ticksPerSecond }: Plant, tick: number, length: SectionLength): number => {
  const size = Math.round(length * ticksPerSecond);
  return (Math.floor(tick / size) + 1) * size;
};

/** 区切れる計算の、本体。`goal` の時刻か、大きなできごとか、次の予定の操作の時刻で終わる。`every` は、`onState` を呼ぶ間隔（刻み） */
function begin(plant: Plant, from: State, goal: number, every: number, { onTick, onState }: Watcher): SectionRun {
  const reached = rangeEnd(plant, from);
  let result: Advance | null = reached ? Object.freeze({ kind: 'at-end', reason: reached }) : null;
  let { state, events } = applySchedule(plant, from);
  const end = Math.min(goal, plant.schedule[state.applied]?.tick ?? goal);
  let sum: Heats = { fission: 0, decay: 0, turbine: 0, dump: 0 };
  let isFresh = true;
  let phase: 'waiting' | 'running' | 'failed' = 'waiting';

  const proceed = (ticks: number): Advance | null => {
    if (isFresh) {
      isFresh = false;
      onTick?.(glanceAt(plant, state));
      onState?.(deepFreeze(state));
    }
    // 何万回も回るので、途中の値は手元に置く
    let now = state;
    let { fission, decay, turbine, dump } = sum;
    let stopped = false;
    for (let left = ticks; now.tick < end && !stopped && left > 0; left -= 1) {
      const tick = advanceTick(plant, now);
      if (typeof tick === 'string') return Object.freeze({ kind: 'cannot-compute', reason: tick });
      now = tick.state;
      fission += tick.heats.fission;
      decay += tick.heats.decay;
      turbine += tick.heats.turbine;
      dump += tick.heats.dump;
      if (tick.events.length > 0) {
        events.push(...tick.events);
        stopped = tick.events.some(isMajor);
      }
      onTick?.(glanceAt(plant, now));
      if (onState && (stopped || now.tick === end || now.tick % every === 0)) onState(deepFreeze(now));
    }
    state = now;
    sum = { fission, decay, turbine, dump };
    if (now.tick < end && !stopped) return null;

    const { fuelCapacity, waterCapacity, steamSideCapacity } = plant.heat;
    const fuel = fuelCapacity * (now.fuel - from.fuel);
    const water = waterCapacity * (now.water - from.water);
    const steamSide = steamSideCapacity * (now.steamSide - from.steamSide);
    const residual = fission + decay - turbine - dump - fuel - water - steamSide;
    return deepFreeze({ kind: 'advanced', state: now, events, energy: { fission, decay, turbine, dump, fuel, water, steamSide, residual } } as const);
  };

  return {
    next(ticks = Infinity) {
      if (!(ticks >= 1)) throw new RangeError('進める刻みの数は、1 以上にしてください');
      if (phase === 'running') throw new Error('計算の途中を見る関数から、同じ計算は進められません');
      if (phase === 'failed') throw new Error('途中で例外が起きた計算は、続けられません');
      if (result) return result;
      phase = 'running';
      try {
        result = proceed(ticks);
        phase = 'waiting';
      } finally {
        if (phase === 'running') phase = 'failed'; // 見る関数が、例外を投げた
      }
      return result;
    },
  };
}

/**
 * 次の目盛りまでの計算を、始める。大きなできごとが起きるか、次の予定の操作の時刻に着いたら、そこで終わる。
 * 計算できなければ、理由だけを返す。渡した状態は、どの場合も変わらない（ENG-03・ENG-07）。
 */
export function startSection(plant: Plant, from: State, length: SectionLength, watcher: Watcher = {}): SectionRun {
  return begin(plant, from, markAfter(plant, from.tick, length), length === SECTION_LENGTHS[0] ? 1 : plant.ticksPerSecond / TENTHS, watcher);
}

/** 次の目盛りまで進める。`startSection()` を、終わりまで進めたもの */
export const advance = (plant: Plant, from: State, length: SectionLength): Advance => startSection(plant, from, length).next() as Advance;

/**
 * 記録の状態から、時刻 `tick` まで進めた状態（設計書 5.3 の 5）。同じ時刻なら、渡した状態をそのまま返す。
 * 大きなできごとか、次の予定の操作を越える時刻は、呼ぶ側の誤りなので例外にする。
 */
export function stateAt(plant: Plant, from: State, tick: number, watcher: Watcher = {}): State {
  if (tick === from.tick) return from;
  if (!Number.isSafeInteger(tick) || tick < from.tick) throw new RangeError(`時刻 ${tick} 刻みには、進められません`);
  const result = begin(plant, from, tick, plant.ticksPerSecond / TENTHS, watcher).next();
  if (result?.kind !== 'advanced' || result.state.tick !== tick) throw new RangeError(`時刻 ${tick} 刻みは、次の区間の中にありません`);
  return result.state;
}
