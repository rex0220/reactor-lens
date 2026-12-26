// 履歴（STP-01〜STP-10。設計書 3.6、AD-16・AD-18・AD-21）
import { type ControlResult, withControls } from './controls';
import type { Change, Plant } from './definition/compile';
import { advance, type Advance, type Energy, isMajor, type SectionLength } from './section';
import { initialState, type State } from './state';
import type { PlantEvent } from './tick';

/** その記録ができた理由。`change` は、実際に変わった操作の値 */
export type Cause = { readonly kind: 'initial' } | { readonly kind: 'section' } | { readonly kind: 'control'; readonly change: Change };

/** 履歴の 1 件。中まで凍結してあるので、外へそのまま渡せる。 */
export interface HistoryRecord {
  /** 初めの状態を 0 とする通し番号。古い記録を捨てても、振り直さない */
  readonly position: number;
  readonly cause: Cause;
  readonly state: State;
  /** この記録までの区間か、操作で起きたこと。いちばん古い記録では空 */
  readonly events: readonly PlantEvent[];
  /** 区間の収支。計算した区間の記録だけが持つ。いちばん古い記録では `null` */
  readonly energy: Energy | null;
}

/** 進めなかった理由。範囲の端にいるか、計算できない */
export type Halt = Exclude<Advance, { readonly kind: 'advanced' }>;

/**
 * 「次のできごとまで」で止まった所（設計書 3.6）。大きなできごと、予定の操作の直前、1 時間の目盛り、
 * 過去位置からたどって着いた最新の記録、途中で止めた、進めなかった。
 */
export type Stop = { readonly kind: 'event' | 'scheduled' | 'mark' | 'latest' | 'interrupted' } | Halt;

/** 「次のできごとまで」を、1 回分ずつ進めるもの（ENG-08） */
export interface EventSearch {
  /** 1 区間計算するか、残っている記録をたどる。止まる所に着けばそれを、まだなら `null` を返す。止まった後は、同じものを返す */
  next(): Stop | null;
  /** 途中で止める。この後の `next()` は、新しい区間を始めずに `interrupted` を返す */
  interrupt(): void;
}

export interface Session {
  readonly plant: Plant;
  /** いまの位置の記録 */
  readonly current: HistoryRecord;
  /** 残っている記録の範囲 */
  readonly oldest: number;
  readonly latest: number;
  /** 残っている記録を読む。位置は動かさない。範囲の外なら例外 */
  record(position: number): HistoryRecord;
  /** 次の記録へ移る。最新位置では、次の目盛りまで 1 区間計算する。進めなければ何も変えず、理由を返す */
  step(length: SectionLength): Halt | null;
  /** 次のできごとまで進む。結果は、`step(600)` の繰り返しと同じ（AD-16） */
  nextEvent(): Stop;
  /** `nextEvent()` を、画面が途中で止められるように、1 回分ずつ進める */
  startNextEvent(): EventSearch;
  /** 1 つ前の記録へ移る。いちばん古い記録では何もせず、false を返す */
  stepBack(): boolean;
  /** 残っている記録へ移る。範囲の外なら例外 */
  seek(position: number): void;
  /** 操作を変える。過去位置なら、後の記録を捨てる。変わらないか、受け付けなければ、履歴も変えない */
  control(change: Change): ControlResult;
  /** 定義の初めの状態だけの履歴に戻す（STP-10） */
  reset(): void;
}

export const DEFAULT_HISTORY_LIMIT = 20_000;

/** 「次のできごとまで」の 1 回分の長さと、何も起きなくても止まる目盛り（s） */
const SEARCH_SECTION = 600;
const SEARCH_MARK = 3600;

const NO_EVENTS: readonly PlantEvent[] = Object.freeze([]);
const INITIAL: Cause = Object.freeze({ kind: 'initial' });
const SECTION: Cause = Object.freeze({ kind: 'section' });

/** 履歴を作る。`limit` は、初めの状態を含む件数の上限。超えたら、古いものから捨てる（STP-06） */
export function createSession(plant: Plant, limit = DEFAULT_HISTORY_LIMIT): Session {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('履歴の上限は、1 以上の整数にしてください');

  const start = (): HistoryRecord => Object.freeze({ position: 0, cause: INITIAL, state: initialState(plant), events: NO_EVENTS, energy: null });
  // slots の head 番目からが、残っている記録。1 件捨てるたびに配列を詰めると遅いので、まとめて詰める
  let slots: (HistoryRecord | undefined)[] = [start()];
  let [head, oldest, position] = [0, 0, 0];
  /** 履歴が動いた回数。「次のできごとまで」の途中で、ほかの操作が履歴を動かしたかを見分ける */
  let moves = 0;
  /** 位置を変えるのは、ここだけにする。回数の数え漏れを防ぐため（付録 B.4） */
  const moveTo = (at: number): void => {
    position = at;
    moves += 1;
  };

  const latest = (): number => oldest + slots.length - head - 1;
  const record = (at: number): HistoryRecord => {
    const found = Number.isSafeInteger(at) && at >= oldest ? slots[head + at - oldest] : undefined;
    if (!found) throw new RangeError(`記録 ${at} は残っていません（${oldest}〜${latest()}）`);
    return found;
  };
  const append = (added: Omit<HistoryRecord, 'position'>): void => {
    slots.length = head + position - oldest + 1; // 過去位置なら、後の記録を捨てる
    moveTo(position + 1);
    slots.push(Object.freeze({ position, ...added }));
    if (slots.length - head <= limit) return;
    slots[head] = undefined;
    head += 1;
    oldest += 1;
    slots[head] = Object.freeze({ ...record(oldest), events: NO_EVENTS, energy: null }); // いちばん古い記録は「始まり」とみなす
    if (head >= limit) {
      slots = slots.slice(head);
      head = 0;
    }
  };

  /** 最新位置で 1 区間計算し、記録を足す。 */
  const compute = (length: SectionLength): Advance => {
    const result = advance(plant, record(position).state, length);
    if (result.kind === 'advanced') append({ cause: SECTION, state: result.state, events: result.events, energy: result.energy });
    return result;
  };

  const step = (length: SectionLength): Halt | null => {
    if (position < latest()) {
      moveTo(position + 1);
      return null;
    }
    const result = compute(length);
    return result.kind === 'advanced' ? null : result;
  };

  const startNextEvent = (): EventSearch => {
    const hour = SEARCH_MARK * plant.ticksPerSecond;
    const mark = (Math.floor(record(position).state.tick / hour) + 1) * hour;
    let seen = moves;
    let stop: Stop | null = null;

    /** 記録が止まる所なら、その種類。重なれば、上のものを返す */
    const stopAt = ({ cause, state, events }: Pick<HistoryRecord, 'cause' | 'state' | 'events'>): Stop | null => {
      if (events.some(isMajor)) return { kind: 'event' };
      // 予定の操作の時刻に着いた区間。同じ時刻に続く、手の操作の記録では止まらない
      if (cause.kind === 'section' && plant.schedule[state.applied]?.tick === state.tick) return { kind: 'scheduled' };
      return state.tick >= mark ? { kind: 'mark' } : null;
    };
    const search = (): Stop | null => {
      if (position === latest()) {
        const result = compute(SEARCH_SECTION);
        // 上限が 1 件だと、足した記録のできごとはすぐ消えるので、履歴に入れる前の結果で決める
        return result.kind === 'advanced' ? stopAt({ cause: SECTION, ...result }) : result;
      }
      while (position < latest()) {
        moveTo(position + 1);
        const found = stopAt(record(position));
        if (found) return found;
      }
      return { kind: 'latest' };
    };
    return {
      next() {
        // ほかの操作で履歴が動いていたら、続きの意味が変わるので、止めたとみなす。同じ記録に戻っていても同じ
        if (!stop && moves !== seen) stop = { kind: 'interrupted' };
        if (stop) return stop;
        stop = search();
        seen = moves;
        return stop;
      },
      interrupt() {
        stop ??= { kind: 'interrupted' };
      },
    };
  };

  return {
    plant,
    get current() {
      return record(position);
    },
    get oldest() {
      return oldest;
    },
    get latest() {
      return latest();
    },
    record,
    step,
    startNextEvent,
    nextEvent() {
      const search = startNextEvent();
      for (;;) {
        const stop = search.next();
        if (stop) return stop;
      }
    },
    stepBack() {
      if (position === oldest) return false;
      moveTo(position - 1);
      return true;
    },
    seek(at) {
      if (record(at).position !== position) moveTo(at);
    },
    control(change) {
      const result = withControls(record(position).state, change);
      if (result.kind !== 'changed') return result;
      const { state } = result;
      // 手動のスクラムのできごとは、操作の記録に付ける（AD-21）
      const events = result.change.scram ? Object.freeze([Object.freeze({ kind: 'scram', tick: state.tick, reason: 'manual' } as const)]) : NO_EVENTS;
      append({ cause: Object.freeze({ kind: 'control', change: result.change }), state, events, energy: null });
      return result;
    },
    reset() {
      slots = [start()];
      [head, oldest] = [0, 0];
      moveTo(0);
    },
  };
}
