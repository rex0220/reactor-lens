import { type HistoryRecord, inspect, type Plant, type State, stateAt } from '../../engine';
import type { Before } from './before';
import type { Player } from './player';

// 前と後（UI-11。docs/architecture.md 5.11、P22）。どちらも計算の結果で、何秒の値かが分かるようにする。

/** `Run` の間に、表を書き換えずにおく秒数 */
export const TABLE_SECONDS = 1;
/** 表を見なくなってから、先へ計算しておくのをやめるまでの秒数。画面は、見ている間、毎秒 10 回ほど表を読む */
const WATCHED_SECONDS = 0.5;
/** これより短い差は、同時とみなす秒数。描画の間隔を足した丸めで、1 回ぶん遅らせないため */
const SAME_MOMENT = 1e-9;

/** 操作の前と、いま */
export interface Operation {
  /** この履歴に、操作の前の記録が無ければ null */
  readonly before: Before | null;
  readonly after: HistoryRecord;
}

/** 比べる時刻の、片方の原子炉 */
export interface Side {
  readonly plant: Plant;
  readonly state: State;
  /** 両方に記録が残っている間の、熱出力の最大（W） */
  readonly highest: number;
  /** 比べる時刻までに、手の操作をしたか */
  readonly isOperated: boolean;
}
/** 組み替えの前と後 */
export type Rebuild =
  | {
      readonly kind: 'compared';
      /** 比べる時刻（刻み） */
      readonly tick: number;
      /** 両方に記録が残っている間の始まり（刻み） */
      readonly since: number;
      /** 組み替える前を、いまの記録の時刻まで動かしていないか */
      readonly isShort: boolean;
      readonly before: Side;
      readonly after: Side;
    }
  /** 比べる時刻の記録が、どちらかに残っていない。`since` より前では比べられない */
  | { readonly kind: 'lost'; readonly plant: Plant; readonly since: number };

/** 記録 `from` からの、途中までの区間。比べる時刻が進んだら、前に計算した所から続ける */
interface Trace {
  last: State;
  /** 刻みごとの熱出力（W）。0 番目が、`from` の時刻 */
  readonly powers: number[];
}

/** 区間を途中まで計算する。控えておくのは、いちばん新しい表に使った区間だけ。10 分の区間は 12 万刻みあり、溜めると大きくなるため */
function createTraces() {
  let kept = new Map<State, Trace>();
  let used = new Map<State, Trace>();
  /** `from` から、同じ区間の中の `tick` まで計算した控え */
  const reach = (plant: Plant, from: State, tick: number): Trace => {
    const trace = used.get(from) ?? kept.get(from) ?? { last: from, powers: [] };
    used.set(from, trace);
    if (tick > trace.last.tick) {
      trace.last = stateAt(plant, trace.last, tick, { onTick: (now) => void (trace.powers[now.tick - from.tick] = now.power) });
    }
    return trace;
  };
  return {
    reach,
    stateAt(plant: Plant, from: State, tick: number): State {
      if (tick === from.tick) return from;
      const { last } = reach(plant, from, tick);
      return last.tick === tick ? last : stateAt(plant, from, tick); // 控えより前へ戻った
    },
    /** `since` から `until` までの、熱出力の最大 */
    highest(plant: Plant, from: State, since: number, until: number): number {
      const { powers } = reach(plant, from, until);
      let highest = 0;
      for (let at = since - from.tick; at <= until - from.tick; at += 1) highest = Math.max(highest, powers[at] as number);
      return highest;
    },
    /** 表を 1 つ作り終えた。使わなかった控えを捨てる */
    finish(): void {
      kept = used;
      used = new Map();
    },
  };
}
type Traces = ReturnType<typeof createTraces>;

/** `upTo` までの記録のうち、時刻 `tick` 以前の、いちばん新しいものの番号。同じ時刻にいくつもあれば、最後のもの */
function lastAt({ recordAt }: Player, upTo: number, tick: number): number {
  let position = upTo;
  while (recordAt(position).state.tick > tick) position -= 1;
  return position;
}
const endOf = ({ latest, recordAt }: Player): number => recordAt(latest).state.tick;

/** 時刻 `tick` の、片方の原子炉。`upTo` は、見てよい、いちばん新しい記録の番号 */
function sideAt(player: Player, upTo: number, tick: number, since: number, traces: Traces): Side {
  const { plant, oldest, recordAt, digestOf, firstControl } = player;
  const base = lastAt(player, upTo, tick);
  const from = recordAt(base).state;
  const state = traces.stateAt(plant, from, tick);
  let highest = inspect(plant, state).power;
  if (from.tick < tick) highest = Math.max(highest, traces.highest(plant, from, Math.max(from.tick, since), tick));
  for (let position = base; position > oldest && recordAt(position).state.tick > since; position -= 1) {
    const record = recordAt(position);
    if (record.cause.kind !== 'section') continue;
    const { state: start } = recordAt(position - 1);
    // 範囲に丸ごと入る区間は、要約から取る。間引いた波形の点からは取らない（1RA-03）
    const digest = start.tick >= since ? digestOf(record) : null;
    highest = Math.max(highest, digest?.top.at.power ?? traces.highest(plant, start, Math.max(start.tick, since), record.state.tick));
  }
  return { plant, state, highest, isOperated: firstControl !== null && firstControl <= base };
}

function rebuildOf(earlier: Player, player: Player, traces: Traces): Rebuild {
  const [now, end] = [player.record.state.tick, endOf(earlier)];
  const tick = Math.min(now, end);
  const since = Math.max(...[earlier, player].map(({ oldest, recordAt }) => recordAt(oldest).state.tick));
  if (since > tick) return { kind: 'lost', plant: player.plant, since };
  const before = sideAt(earlier, earlier.latest, tick, since, traces);
  const after = sideAt(player, player.record.position, tick, since, traces);
  traces.finish();
  return { kind: 'compared', tick, since, isShort: end < now, before, after };
}

export interface Comparer {
  /** 組み替える前の原子炉。無ければ null */
  readonly earlier: Player | null;
  readonly operation: Operation;
  readonly rebuild: Rebuild | null;
  /** 過ぎた秒数を受け取る。再生（player.ts）を進めた後に呼ぶ。操作した後も、0 秒で呼ぶ */
  advance(seconds: number): void;
}

/** 動かしたことがあるか。動かしていない原子炉は、比べる相手にしない */
export const hasMoved = (player: Player): boolean => endOf(player) > player.recordAt(player.oldest).state.tick;

export function createComparer(player: Player, earlier: Player | null): Comparer {
  /** 書き換える間隔を空ける。止まっている間は、いつも、いまの記録のもの。長い計算の途中は、始める前のもの */
  const paced = <T>(make: (last: T | null) => T) => {
    let last: { readonly value: T } | null = null;
    let age = 0;
    return {
      advance(seconds: number): void {
        age = player.motion === 'run' ? age + seconds : Infinity; // 止まっている間に動かした後の `Run` で、前に見た表を出さない
      },
      get value(): T {
        const isHeld = player.motion === 'work' || (player.motion === 'run' && age < TABLE_SECONDS - SAME_MOMENT);
        if (last !== null && isHeld) return last.value;
        last = { value: make(last?.value ?? null) };
        age = 0;
        return last.value;
      },
    };
  };
  const operation = paced<Operation>(() => ({ before: player.baseline, after: player.record }));
  const traces = createTraces();
  /** 前に表を作ったときの、いまの記録と、いちばん古い記録の番号。同じ記録に戻っても、その間に古い記録が捨てられていれば、範囲が変わる */
  let made: { readonly record: HistoryRecord; readonly oldest: number } | null = null;
  const rebuild = paced<Rebuild | null>((last) => {
    if (earlier === null) return null;
    const { record, oldest } = player;
    if (last !== null && made?.record === record && made.oldest === oldest) return last;
    made = { record, oldest };
    return rebuildOf(earlier, player, traces);
  });
  /** 表を最後に読んでからの秒数 */
  let unread = Infinity;
  /** `Run` の間、組み替える前の原子炉を、描画のたびに少しずつ先へ計算しておく。1 秒ぶんをまとめて計算すると、描画が止まって見える */
  const prepare = (): void => {
    if (earlier === null || player.motion !== 'run' || unread > WATCHED_SECONDS) return;
    const tick = Math.min(player.record.state.tick, endOf(earlier));
    if (tick < earlier.recordAt(earlier.oldest).state.tick) return; // 比べられない
    traces.reach(earlier.plant, earlier.recordAt(lastAt(earlier, earlier.latest, tick)).state, tick);
  };
  return {
    earlier,
    get operation() {
      return operation.value;
    },
    get rebuild() {
      unread = 0;
      return rebuild.value;
    },
    advance(seconds) {
      operation.advance(seconds);
      rebuild.advance(seconds);
      unread += seconds;
      prepare();
    },
  };
}
