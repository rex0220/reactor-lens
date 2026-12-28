// 履歴（STP-01〜STP-10・ENG-08・SHR-04。設計書 3.6・5.3、AD-16・AD-18・AD-21・AD-23）
import { type ControlResult, withControls } from './controls';
import type { Change, Plant } from './definition/compile';
import { type Added, controlRecord, type HistoryRecord, NO_EVENTS, sectionRecord } from './record';
import { connect, isStart } from './restore';
import { type Advance, isMajor, type SectionLength, type SectionRun, startSection, type Watcher } from './section';
import { initialState, type State } from './state';
import type { PlantEvent } from './tick';

/** 進めなかった理由。範囲の端にいるか、計算できない */
export type Halt = Exclude<Advance, { readonly kind: 'advanced' }>;

/**
 * 「次のできごとまで」で止まった所（設計書 3.6）。大きなできごと、予定の操作の直前、目盛り（1 時間か、キセノンを計算する実験では 24 時間）、
 * 過去位置からたどって着いた最新の記録、途中で止めた、進めなかった。
 */
export type Stop = { readonly kind: 'event' | 'scheduled' | 'mark' | 'latest' } | Interrupted | Halt;

/** 1 件進んだ。`events` は、着いた記録のできごと。上限が 1 件だと、足した記録のできごとはすぐ消えるので、ここで渡す */
export type Done = { readonly kind: 'done'; readonly events: readonly PlantEvent[] };

/** 途中で止めたか、計算の途中に、ほかの操作が履歴を動かした */
export type Interrupted = { readonly kind: 'interrupted' };

/** 画面が途中で止められるように、少しずつ進める計算（ENG-08） */
export interface Computation<T> {
  /**
   * 刻みを `ticks` 個まで進める。省けば、いまの区間の終わりまで。1 回で、区間の終わりは越えない。
   * 終われば結果を、まだなら `null` を返す。終わった後は、同じものを返す。
   * 見る関数の中からは呼べない。見る関数が例外を投げたら、何も残さずに、その例外を外へ出し、後は `interrupted` を返す。
   */
  next(ticks?: number): T | Interrupted | null;
  /** 途中で止める。計算していた区間は、記録にしない */
  interrupt(): void;
}

/** 途中の状態から始めるときの、初めの記録（SHR-04）。`restoreState()` を通した状態を渡す */
export interface Opening {
  readonly state: State;
  /** 直前の記録の状態。製品の 1 件の記録としてつながるときだけ残す */
  readonly before?: State | null;
  /** つながりを調べるための計算を見る関数。つながらなければ（`droppedBefore`）、受け取った値は使わない */
  readonly watcher?: Watcher;
}

export interface SessionOptions {
  /** 初めの状態を含む件数の上限。超えたら、古いものから捨てる（STP-06） */
  readonly limit?: number;
  readonly opening?: Opening;
}

export interface Session {
  readonly plant: Plant;
  /** いまの位置の記録 */
  readonly current: HistoryRecord;
  /** 残っている記録の範囲 */
  readonly oldest: number;
  readonly latest: number;
  /** 渡された直前の記録を、つながらないので使わなかったか */
  readonly droppedBefore: boolean;
  /** 残っている記録を読む。位置は動かさない。範囲の外なら例外 */
  record(position: number): HistoryRecord;
  /** 次の記録へ移る。最新位置では、次の目盛りまで 1 区間計算する。進めなければ何も変えず、理由を返す */
  step(length: SectionLength): Halt | null;
  /** `step()` を、区切りながら進める */
  startStep(length: SectionLength, watcher?: Watcher): Computation<Done | Halt>;
  /** 次のできごとまで進む。結果は、`step(600)` の繰り返しと同じ（AD-16） */
  nextEvent(): Stop;
  /** `nextEvent()` を、区切りながら進める。1 区間が終わるたびに、記録を足す */
  startNextEvent(watcher?: Watcher): Computation<Stop>;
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

/** 「次のできごとまで」の 1 区間の長さと、何も起きなくても止まる目盛り（s）。谷に入ってから出るまでは、約 13 時間ある（AD-34） */
const SEARCH_SECTION = 600;
const SEARCH_MARK = 3600;
const SLOW_SEARCH_MARK = 24 * 3600;

const INITIAL = Object.freeze({ kind: 'initial' } as const);
const OPENED = Object.freeze({ kind: 'opened' } as const);
const doneWith = (events: readonly PlantEvent[]): Done => Object.freeze({ kind: 'done', events });
const INTERRUPTED: Interrupted = Object.freeze({ kind: 'interrupted' });
/** 計算を捨てる合図。外へは出さないので、見る関数が投げたものと取り違えない */
const ABANDONED = Symbol('abandoned');

/** 履歴を作る。`opening` を渡せば、その状態から始める */
export function createSession(plant: Plant, { limit = DEFAULT_HISTORY_LIMIT, opening }: SessionOptions = {}): Session {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('履歴の上限は、1 以上の整数にしてください');

  const start = (cause: HistoryRecord['cause'], state: State): HistoryRecord => Object.freeze({ position: 0, cause, state, events: NO_EVENTS, energy: null });
  // slots の head 番目からが、残っている記録。1 件捨てるたびに配列を詰めると遅いので、まとめて詰める
  let slots: (HistoryRecord | undefined)[] = [start(INITIAL, initialState(plant))];
  let [head, oldest, position] = [0, 0, 0];
  /** 履歴が動いた回数。計算の途中で、ほかの操作が履歴を動かしたかを見分ける */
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
  const append = (added: Added): void => {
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

  const linked = opening?.before ? connect(plant, opening.before, opening.state, opening.watcher) : null;
  if (opening) {
    const first = linked && opening.before ? opening.before : opening.state;
    slots = [start(isStart(plant, first) ? INITIAL : OPENED, first)]; // 初めの状態なら、それより前は無い
  }
  if (linked) append(linked);

  /**
   * 少しずつ進める計算。`proceed` は、刻みを `ticks` 個まで進め、終われば結果を返す。
   * 履歴が動いたか、止められたら、`interrupted` で終わる。見る関数は、`next()` の中から外のコードを呼ぶので、呼んだ後にも毎回確かめる（付録 B.5 の 1A-08、B.6 の 1RA-07）。
   */
  const compute = <T>(watcher: Watcher, proceed: (ticks: number, watcher: Watcher) => T | null): Computation<T> => {
    let seen = moves;
    let end: T | Interrupted | null = null;
    let isRunning = false;
    const guard = <V>(watch: ((value: V) => void) | undefined): ((value: V) => void) | undefined =>
      watch && ((value) => {
        watch(value);
        if (end || moves !== seen) throw ABANDONED; // 下の catch で受ける。区間の計算は、ここで捨てる
      });
    const guarded: Watcher = { onTick: guard(watcher.onTick), onState: guard(watcher.onState) };
    return {
      next(ticks = Infinity) {
        if (isRunning) throw new Error('計算の途中を見る関数から、同じ計算は進められません');
        if (moves !== seen) end ??= INTERRUPTED; // 同じ記録に戻っていても、続きの意味が変わる
        if (end) return end;
        isRunning = true;
        try {
          end = proceed(ticks, guarded);
          seen = moves;
        } catch (error) {
          end = INTERRUPTED;
          if (error !== ABANDONED) throw error;
        } finally {
          isRunning = false;
        }
        return end;
      },
      interrupt() {
        end ??= INTERRUPTED;
      },
    };
  };
  /** 最新位置から 1 区間を計算し、終わったら記録を足す */
  const sectionOf = (length: SectionLength, watcher: Watcher): SectionRun => {
    const section = startSection(plant, record(position).state, length, watcher);
    return {
      next(ticks) {
        const result = section.next(ticks);
        if (result?.kind === 'advanced') append(sectionRecord(result));
        return result;
      },
    };
  };

  const startStep = (length: SectionLength, watcher: Watcher = {}): Computation<Done | Halt> => {
    let section: SectionRun | null = null;
    return compute(watcher, (ticks, guarded) => {
      if (!section && position < latest()) {
        moveTo(position + 1);
        return doneWith(record(position).events);
      }
      section ??= sectionOf(length, guarded);
      const result = section.next(ticks);
      return result?.kind === 'advanced' ? doneWith(result.events) : result;
    });
  };

  const startNextEvent = (watcher: Watcher = {}): Computation<Stop> => {
    const size = (plant.slow ? SLOW_SEARCH_MARK : SEARCH_MARK) * plant.ticksPerSecond;
    const mark = (Math.floor(record(position).state.tick / size) + 1) * size;
    let section: SectionRun | null = null;

    /** 記録が止まる所なら、その種類。重なれば、上のものを返す */
    const stopAt = ({ cause, state, events }: Added): Stop | null => {
      if (events.some(isMajor)) return { kind: 'event' };
      // 予定の操作の時刻に着いた区間。同じ時刻に続く、手の操作の記録では止まらない
      if (cause.kind === 'section' && plant.schedule[state.applied]?.tick === state.tick) return { kind: 'scheduled' };
      return state.tick >= mark ? { kind: 'mark' } : null;
    };
    return compute(watcher, (ticks, guarded) => {
      if (section || position === latest()) {
        section ??= sectionOf(SEARCH_SECTION, guarded);
        const result = section.next(ticks);
        if (!result) return null;
        section = null;
        // 上限が 1 件だと、足した記録のできごとはすぐ消えるので、履歴に入れる前の結果で決める
        return result.kind === 'advanced' ? stopAt(sectionRecord(result)) : result;
      }
      while (position < latest()) {
        moveTo(position + 1);
        const found = stopAt(record(position));
        if (found) return found;
      }
      return { kind: 'latest' };
    });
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
    droppedBefore: Boolean(opening?.before) && !linked,
    record,
    step(length) {
      const end = startStep(length).next();
      return end && 'reason' in end ? end : null;
    },
    startStep,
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
      append(controlRecord(result));
      return result;
    },
    reset() {
      slots = [start(INITIAL, initialState(plant))];
      [head, oldest] = [0, 0];
      moveTo(0);
    },
  };
}
