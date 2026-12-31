// 1 区間の計算と、エネルギーの収支（STP-01・STP-02・PHY-07・ENG-08。設計書 3.5・5.3、AD-14・AD-15・AD-23）
import { deepFreeze } from './definition/compile';
import type { EnergyOf, EventOf, GlanceOf, Plant, PlantEvent, PlantOf, RangeEndOf, ReactorType, StateOf } from './kinds';
import type { Failure } from './reactor';
import { checkPair, reactorOf } from './reactors';
import { TENTHS } from './units';

/** 1 区間の長さ（s）。その倍数の時刻が、目盛りになる */
export const SECTION_LENGTHS = [0.1, 1, 60, 600, 3600] as const;
export type SectionLength = (typeof SECTION_LENGTHS)[number];

export type Advance<T extends ReactorType = ReactorType> =
  | { readonly kind: 'advanced'; readonly state: StateOf<T>; readonly events: readonly EventOf<T>[]; readonly energy: EnergyOf<T> }
  /** 初めから、範囲の端にいる */
  | { readonly kind: 'at-end'; readonly reason: RangeEndOf<T> }
  | { readonly kind: 'cannot-compute'; readonly reason: Failure };

/** 大きなできごと。区間は、ここで終わる（STP-02） */
export const isMajor = ({ kind }: PlantEvent): boolean => kind === 'scram' || kind === 'critical' || kind === 'relief-open' || kind === 'rod-limit' || kind === 'rods-out' || kind === 'range-end';

/** 時刻が来ている予定の操作を入れる（AD-15）。スクラムの後で入れなかった項目も、できごとに書く（STP-08）。 */
export function applySchedule<T extends ReactorType>(plant: PlantOf<T>, state: StateOf<T>): { state: StateOf<T>; events: EventOf<T>[] } {
  const { applyChange, skippedIn } = reactorOf<T>(plant);
  const due = plant.schedule[state.applied];
  if (!due || due.tick > state.tick) return { state, events: [] };
  const { change } = due;
  const { tick, scram } = state;
  const events = [{ kind: 'scheduled', tick, change, skipped: scram ? skippedIn(change) : [] }] as unknown as EventOf<T>[];
  if (change.scram && !scram) events.push({ kind: 'scram', tick, reason: 'manual' } as EventOf<T>);
  return { state: { ...applyChange(state, change), applied: state.applied + 1 } as unknown as StateOf<T>, events };
}

/** 計算の途中を見る関数。同じ刻みでは、`onTick` を先に呼ぶ */
export interface Watcher<T extends ReactorType = ReactorType> {
  /** 区間の初め（予定の操作を入れた後）と、すべての刻み */
  readonly onTick?: (glance: GlanceOf<T>) => void;
  /** 区間の初め、0.1 秒の目盛り、終わりの、凍結した状態。0.1 秒の区間では、すべての刻み */
  readonly onState?: (state: StateOf<T>) => void;
}

/** 途中で区切れる、1 区間の計算（ENG-08、AD-23） */
export interface SectionRun<T extends ReactorType = ReactorType> {
  /** 刻みを `ticks` 個まで進める。省けば、終わりまで。終われば `advance()` と同じ結果を、まだなら `null` を返す */
  next(ticks?: number): Advance<T> | null;
}

/** `tick` より後の、最初の目盛り */
export const markAfter = ({ ticksPerSecond }: Pick<Plant, 'ticksPerSecond'>, tick: number, length: SectionLength): number => {
  const size = Math.round(length * ticksPerSecond);
  return (Math.floor(tick / size) + 1) * size;
};

/** 区切れる計算の、本体。`goal` の時刻か、大きなできごとか、次の予定の操作の時刻で終わる。`every` は、`onState` を呼ぶ間隔（刻み） */
function begin<T extends ReactorType>(plant: PlantOf<T>, from: StateOf<T>, goal: number, every: number, { onTick, onState }: Watcher<T>): SectionRun<T> {
  checkPair(plant, from);
  const { rangeEnd, advanceTick, glanceAt, openLedger } = reactorOf<T>(plant);
  const reached = rangeEnd(plant, from);
  let result: Advance<T> | null = reached ? Object.freeze({ kind: 'at-end', reason: reached }) : null;
  let { state, events } = applySchedule<T>(plant, from);
  const end = Math.min(goal, plant.schedule[state.applied]?.tick ?? goal);
  const ledger = openLedger(plant);
  let isFresh = true;
  let phase: 'waiting' | 'running' | 'failed' = 'waiting';

  const proceed = (ticks: number): Advance<T> | null => {
    if (isFresh) {
      isFresh = false;
      onTick?.(glanceAt(plant, state));
      onState?.(deepFreeze(state));
    }
    // 何万回も回るので、途中の値は手元に置く
    let now = state;
    let stopped = false;
    for (let left = ticks; now.tick < end && !stopped && left > 0; left -= 1) {
      const tick = advanceTick(plant, now);
      if (typeof tick === 'string') return Object.freeze({ kind: 'cannot-compute', reason: tick });
      now = tick.state;
      ledger.add(tick.heats);
      if (tick.events.length > 0) {
        events.push(...tick.events);
        stopped = tick.events.some(isMajor);
      }
      onTick?.(glanceAt(plant, now));
      if (onState && (stopped || now.tick === end || now.tick % every === 0)) onState(deepFreeze(now));
    }
    state = now;
    if (now.tick < end && !stopped) return null;
    return deepFreeze({ kind: 'advanced', state: now, events, energy: ledger.close(from, now) } as const);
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
export function startSection<T extends ReactorType>(plant: PlantOf<T>, from: StateOf<T>, length: SectionLength, watcher: Watcher<T> = {}): SectionRun<T> {
  return begin<T>(plant, from, markAfter(plant, from.tick, length), length === SECTION_LENGTHS[0] ? 1 : plant.ticksPerSecond / TENTHS, watcher);
}

/** 次の目盛りまで進める。`startSection()` を、終わりまで進めたもの */
export const advance = <T extends ReactorType>(plant: PlantOf<T>, from: StateOf<T>, length: SectionLength): Advance<T> => startSection<T>(plant, from, length).next() as Advance<T>;

/**
 * 記録の状態から、時刻 `tick` まで進めた状態（設計書 5.3 の 5）。同じ時刻なら、渡した状態をそのまま返す。
 * 大きなできごとか、次の予定の操作を越える時刻は、呼ぶ側の誤りなので例外にする。
 */
export function stateAt<T extends ReactorType>(plant: PlantOf<T>, from: StateOf<T>, tick: number, watcher: Watcher<T> = {}): StateOf<T> {
  checkPair(plant, from);
  if (tick === from.tick) return from;
  if (!Number.isSafeInteger(tick) || tick < from.tick) throw new RangeError(`時刻 ${tick} 刻みには、進められません`);
  const result = begin<T>(plant, from, tick, plant.ticksPerSecond / TENTHS, watcher).next();
  if (result?.kind !== 'advanced' || result.state.tick !== tick) throw new RangeError(`時刻 ${tick} 刻みは、次の区間の中にありません`);
  return result.state;
}
