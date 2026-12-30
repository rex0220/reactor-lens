import { type HistoryRecord, isMajor, type ReactorType, type StateOf } from '../../engine';
import { type Digest, explain, findPast, joinDigests, type Point, pointOf, type Story } from '../../explain';
import type { Player } from './player';

// 解説を、いつ書き換えるか（docs/architecture.md 5.9）。何を書くかは src/explain/ が決める。
//
// 止まっている間は、いまの記録の解説を、長い計算の途中は、計算を始めた記録の解説を出す。`Run` の間は、間を空けて、前に書き換えてからの記録をまとめて書く。

/** `Run` の間に、書いた解説を残しておく秒数。大きなできごとを書いた後は、長くする */
export const KEEP_SECONDS = 1;
export const KEEP_MAJOR_SECONDS = 2;
/** これより短い差は、同時とみなす秒数。描画の間隔を足した丸めで、1 回ぶん遅らせないため */
const SAME_MOMENT = 1e-9;

export interface Teller<T extends ReactorType = ReactorType> {
  /** いま出す解説。変わらない間は、同じ値 */
  readonly story: Story<T>;
  /** 過ぎた秒数を受け取る。再生（player.ts）を進めた後に呼ぶ。操作した後も、0 秒で呼ぶ */
  advance(seconds: number): void;
}

export function createTeller<T extends ReactorType>(player: Player<T>): Teller<T> {
  /** 記録ごとの、臨界の棒の位置の見込みに使う点。1 度だけ求める。履歴は 2 万件まであるので、毎回求め直すと、図が止まる */
  const points = new WeakMap<StateOf<T>, Point | null>();
  const pointIn = ({ state }: HistoryRecord<T>): Point | null => {
    let point = points.get(state);
    if (point === undefined) points.set(state, (point = pointOf<T>(player.plant, state)));
    return point;
  };
  function* pointsBefore(position: number): Iterable<Point | null> {
    for (let at = position - 1; at >= player.oldest; at -= 1) yield pointIn(player.recordAt(at));
  }
  /** 見込みに使う、前に落ち着いた点。解説は履歴を持たないので、ここで探す（8.9） */
  const pastOf = (record: HistoryRecord<T>): Point | null => findPast<T>(player.plant, pointIn(record), pointsBefore(record.position));
  /** 1 つ前の記録が残っていない記録の解説。見込みに使える前の点も無いので、始めの点を使う */
  const tellAlone = (record: HistoryRecord<T>): Story<T> => explain<T>({ plant: player.plant, before: null, records: [record], digest: null });
  /** `from` の次から `to` までの記録の解説。`from` が残っていなければ、残っている、いちばん古い記録から */
  const tell = (from: number, to: number): Story<T> => {
    const start = Math.max(from, player.oldest);
    if (start >= to) return tellAlone(player.recordAt(to));
    const [first, ...rest] = Array.from({ length: to - start }, (_, i) => player.recordAt(start + 1 + i));
    if (first === undefined) throw new RangeError('解説する記録がありません');
    const records = [first, ...rest] as const;
    // 操作の記録には、要約が無い。区間の記録に無ければ、間が分からないので、つなげない
    const digests = records.filter(({ cause }) => cause.kind === 'section').map((record) => player.digestOf(record));
    const joined = digests.reduce<Digest<T> | null>((sum, digest, i) => (i === 0 ? digest : sum && digest && joinDigests(sum, digest)), null);
    return explain<T>({ plant: player.plant, before: player.recordAt(start), records, digest: joined, past: pastOf(records.at(-1) ?? first) });
  };

  /** 1 件の解説の控え。いちばん古くなった記録は、履歴が別の値に作り替えるので、記録だけを比べればよい */
  let kept: { readonly record: HistoryRecord<T>; readonly story: Story<T> } | null = null;
  const tellNow = (): Story<T> => {
    const { subject } = player;
    // 長い計算の途中で、始めた記録が上限で捨てられていることがある
    if (kept?.record !== subject) kept = { record: subject, story: subject.position > player.oldest ? tell(subject.position - 1, subject.position) : tellAlone(subject) };
    return kept.story;
  };

  /** `Run` の間に書いた解説。`to` は、書いた、いちばん新しい記録。`keep` は、残しておく秒数 */
  let written: { readonly to: number; readonly story: Story<T>; readonly keep: number } | null = null;
  let age = 0;
  const write = (to: number, keep: number): void => {
    written = { to, story: tell(written?.to ?? to - 1, to), keep };
    age = 0;
  };
  /** 前に書いた後の、いちばん新しい大きなできごとの記録。無ければ null */
  const majorAfter = (position: number): number | null => {
    for (let at = player.record.position; at > Math.max(position, player.oldest); at -= 1) if (player.recordAt(at).events.some(isMajor)) return at;
    return null;
  };

  return {
    get story() {
      return written?.story ?? tellNow();
    },
    advance(seconds) {
      const { motion, record } = player;
      if (motion !== 'run') {
        written = null;
        return;
      }
      if (written === null) {
        written = { to: record.position, story: tellNow(), keep: KEEP_SECONDS };
        age = 0;
        return;
      }
      age += seconds;
      const isDue = age >= written.keep - SAME_MOMENT;
      // 大きなできごとを出している間は、次のできごとも待つ
      if (!isDue && written.keep === KEEP_MAJOR_SECONDS) return;
      const major = majorAfter(written.to);
      if (major !== null) write(major, KEEP_MAJOR_SECONDS);
      else if (isDue && record.position > written.to) write(record.position, KEEP_SECONDS);
    },
  };
}
