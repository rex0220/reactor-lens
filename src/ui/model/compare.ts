import { type HistoryRecord, inspect, type Plant, type State, stateAt } from '../../engine/pwr-only';
import type { Digest } from '../../explain';
import type { Before } from './before';
import type { Player } from './player';

// 前と後（UI-11。docs/architecture.md 5.11、P22）。どちらも計算の結果で、何秒の値かが分かるようにする。

/** `Run` の間に、表を書き換えずにおく秒数 */
export const TABLE_SECONDS = 1;
/** 表を見なくなってから、先へ計算しておくのをやめるまでの秒数。画面は、見ている間、毎秒 10 回ほど表を読む */
const WATCHED_SECONDS = 0.5;
/** これより短い差は、同時とみなす秒数。描画の間隔を足した丸めで、1 回ぶん遅らせないため */
const SAME_MOMENT = 1e-9;
/** 描画の時間が残っているかを見るまでに、続けて計算する長さ（秒） */
const CHUNK_SECONDS = 1;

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
  /** 共有 URL で途中から開いたなら、その時刻（刻み）。それより前に操作したかは、分からない（5.12） */
  readonly openedAt: number | null;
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
  /** 比べる時刻の記録が、どちらかに無い。`since` より前では比べられない。`isOpened` なら、組み替える前を、共有 URL でそこから開いたため。偽なら、上限で捨てたため */
  | { readonly kind: 'lost'; readonly plant: Plant; readonly since: number; readonly isOpened: boolean }
  /** 開いたばかりで、まだ計算の途中。出しておく表も無い */
  | { readonly kind: 'pending' };

/** 計算し直す区間。記録の状態 `from` から、その次の記録までの間の `to`（刻み）まで */
interface Part {
  readonly plant: Plant;
  readonly from: State;
  readonly to: number;
}
/** その区間の、途中まで計算した控え。比べる時刻が進んだら、続きから計算する */
interface Trace {
  last: State;
  /** 刻みごとの熱出力（W）。0 番目が、`from` の時刻 */
  readonly powers: number[];
}

/** 計算し直す区間の控え。残すのは、いま作る表の区間だけ。10 分の区間は 12 万刻みあり、溜めると大きくなるため */
function createTraces() {
  let kept = new Map<State, Trace>();
  const of = ({ from }: Part): Trace => kept.get(from) ?? { last: from, powers: [] };
  return {
    of,
    /** どの区間も、終わりまで計算する。まだ途中なら false。途中でも、1 回に少なくとも `CHUNK_SECONDS` は進む */
    reach(parts: readonly Part[], hasTime: () => boolean): boolean {
      kept = new Map(parts.map((part) => [part.from, of(part)]));
      let may = true;
      for (const part of parts) {
        const { plant, from, to } = part;
        const trace = of(part);
        if (trace.last.tick > to) trace.last = from; // 控えより前へ戻った
        while (trace.last.tick < to) {
          if (!may) return false;
          const next = Math.min(trace.last.tick + CHUNK_SECONDS * plant.ticksPerSecond, to);
          trace.last = stateAt(plant, trace.last, next, { onTick: (now) => void (trace.powers[now.tick - from.tick] = now.power) });
          may = hasTime();
        }
      }
      return true;
    },
  };
}

/** `upTo` までの記録のうち、時刻 `tick` 以前の、いちばん新しいものの番号。同じ時刻にいくつもあれば、最後のもの。いちばん古い記録は、`tick` 以前とする */
function lastAt({ oldest, recordAt }: Player, upTo: number, tick: number): number {
  let [low, high] = [oldest, upTo];
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (recordAt(middle).state.tick <= tick) low = middle;
    else high = middle - 1;
  }
  return low;
}
const endOf = ({ latest, recordAt }: Player): number => recordAt(latest).state.tick;

/** 比べるために、片方の原子炉から取るもの */
interface Plan {
  readonly player: Player;
  /** 比べる時刻以前の、いちばん新しい記録の番号 */
  readonly base: number;
  /** この記録から `base` までの区間は、範囲に丸ごと入る */
  readonly whole: number;
  /** 範囲に一部だけ入る区間。`base` の先と、範囲の始まりをまたぐもの */
  readonly parts: readonly Part[];
}
/** `upTo` は、見てよい、いちばん新しい記録の番号 */
function planFor(player: Player, upTo: number, tick: number, since: number): Plan {
  const { plant, recordAt } = player;
  const base = lastAt(player, upTo, tick);
  const edge = lastAt(player, base, since);
  const [{ state: from }, { state: start }] = [recordAt(base), recordAt(edge)];
  const ahead: readonly Part[] = from.tick < tick ? [{ plant, from, to: tick }] : [];
  if (edge === base || start.tick === since) return { player, base, whole: edge, parts: ahead };
  return { player, base, whole: edge + 1, parts: [...ahead, { plant, from: start, to: recordAt(edge + 1).state.tick }] };
}

/** `parts` は、計算し終えていること */
function sideOf({ player, base, whole, parts }: Plan, tick: number, since: number, traces: Traces): Side {
  const { plant, recordAt, digestOf, firstControl, openedAt } = player;
  const { state: from } = recordAt(base);
  const state = from.tick === tick ? from : traces.of(parts[0] as Part).last;
  let highest = inspect(plant, state).power;
  for (const part of parts) {
    const { powers } = traces.of(part);
    for (let at = Math.max(part.from.tick, since); at <= part.to; at += 1) highest = Math.max(highest, powers[at - part.from.tick] as number);
  }
  for (let position = whole + 1; position <= base; position += 1) {
    const record = recordAt(position);
    // 丸ごと入る区間は、要約から取る。どの区間の記録にもある。間引いた波形の点からは取らない（1RA-03）
    if (record.cause.kind === 'section') highest = Math.max(highest, (digestOf(record) as Digest).top.at.power);
  }
  return { plant, state, highest, isOperated: firstControl !== null && firstControl <= base, openedAt };
}
type Traces = ReturnType<typeof createTraces>;

export interface Comparer {
  /** 組み替える前の原子炉。無ければ null */
  readonly earlier: Player | null;
  readonly operation: Operation;
  readonly rebuild: Rebuild | null;
  /** 見ている表の計算が、まだ途中か。止まっていても、描画のたびに `advance` を呼ぶ */
  readonly isBusy: boolean;
  /** 過ぎた秒数を受け取る。再生（player.ts）を進めた後に呼ぶ。操作した後も、0 秒で呼ぶ。`hasTime` は、この描画でまだ計算してよいか */
  advance(seconds: number, hasTime: () => boolean): void;
}

/** 動かしたことがあるか。動かしていない原子炉は、比べる相手にしない */
export const hasMoved = (player: Player): boolean => endOf(player) > player.recordAt(player.oldest).state.tick;

export function createComparer(player: Player, earlier: Player | null): Comparer {
  /** 表を書き換えてよいか。`Run` でなければ、いつでもよい。`shown` は、出している表の相手 */
  const createPace = (shown: () => HistoryRecord | undefined) => {
    let age = 0;
    let isRunning = false;
    return {
      advance(seconds: number): void {
        // 表を見ずに動かしてから `Run` したなら、すぐ書き換える
        age = isRunning ? age + seconds : shown() === player.record ? 0 : Infinity;
        isRunning = player.motion === 'run';
      },
      get isDue(): boolean {
        return player.motion !== 'run' || age >= TABLE_SECONDS - SAME_MOMENT;
      },
      restart: (): void => void (age = 0),
    };
  };

  let operation: Operation | null = null;
  const operationPace = createPace(() => operation?.after);

  const traces = createTraces();
  /** できあがった表と、その相手。同じ記録に戻っても、その間に古い記録が捨てられていれば、範囲が変わる */
  let made: { readonly record: HistoryRecord; readonly oldest: number; readonly table: Rebuild } | null = null;
  const rebuildPace = createPace(() => made?.record);
  /** `Run` の間に、作り始めた表の相手。できるまで替えない。続けて動いている間だけのもの */
  let goal: HistoryRecord | null = null;
  /** `record` が、いまの記録までの道の上に残っているか。戻る、枝分かれする、上限で捨てられる、のどれかで外れる（1S-01） */
  const isPassed = (record: HistoryRecord): boolean => record.position >= player.oldest && record.position <= player.record.position && player.recordAt(record.position) === record;
  /** 表を最後に読んでからの秒数 */
  let unread = Infinity;

  const isMade = (record: HistoryRecord): boolean => made !== null && made.record === record && made.oldest === player.oldest;
  /** 組み替えの前と後の表を作る。`Run` で書き換える時刻でなければ、要る区間だけを計算しておく */
  const proceed = (hasTime: () => boolean): void => {
    if (earlier === null) return;
    const isRunning = player.motion === 'run';
    if (goal !== null && !(isRunning && isPassed(goal))) goal = null;
    const isDue = made === null || rebuildPace.isDue;
    const record = goal ?? player.subject;
    if (isMade(record)) return;
    goal = isDue && isRunning ? record : null;

    const [now, end] = [record.state.tick, endOf(earlier)];
    const tick = Math.min(now, end);
    const since = Math.max(...[earlier, player].map(({ oldest, recordAt }) => recordAt(oldest).state.tick));
    const tableFor = (): Rebuild | null => {
      if (since > tick) return { kind: 'lost', plant: player.plant, since, isOpened: since === earlier.openedAt };
      const plans = [planFor(earlier, earlier.latest, tick, since), planFor(player, record.position, tick, since)] as const;
      if (!traces.reach(plans.flatMap(({ parts }) => parts), hasTime) || !isDue) return null;
      const [before, after] = plans.map((plan) => sideOf(plan, tick, since, traces)) as [Side, Side];
      return { kind: 'compared', tick, since, isShort: end < now, before, after };
    };
    const table = tableFor();
    if (table === null || !isDue) return;
    made = { record, oldest: player.oldest, table };
    goal = null;
    rebuildPace.restart();
  };

  return {
    earlier,
    get operation() {
      if (operation === null || operationPace.isDue) {
        operation = { before: player.baseline, after: player.subject };
        operationPace.restart();
      }
      return operation;
    },
    get rebuild() {
      if (earlier === null) return null;
      if (unread > WATCHED_SECONDS) [made, goal] = [null, null]; // 閉じている間に古くなった表は、出さない。作りかけの相手も替える
      unread = 0;
      proceed(() => false);
      return made?.table ?? { kind: 'pending' };
    },
    get isBusy() {
      return earlier !== null && unread <= WATCHED_SECONDS && !isMade(player.subject);
    },
    advance(seconds, hasTime) {
      operationPace.advance(seconds);
      rebuildPace.advance(seconds);
      unread += seconds;
      if (unread <= WATCHED_SECONDS) proceed(hasTime);
    },
  };
}
