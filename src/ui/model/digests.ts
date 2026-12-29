import { type GlanceOf, type HistoryRecord, inspect, type PlantOf, type ReactorType, type StateOf } from '../../engine';
import { createDigester, type Digest, type Digester } from '../../explain';

// 記録ごとの、区間の要約（docs/architecture.md 5.9）。解説（teller.ts）で使う。
// 番号でなく、記録に結び付ける。過去位置で操作した後の新しい記録が、捨てた記録の要約を使わないように（1A-07）。

export interface Digests<T extends ReactorType = ReactorType> {
  /** 次に受け取る区間は、履歴の外の状態 `from` から始まる。共有 URL の、直前の記録（5.3 の 4） */
  open(from: StateOf<T>): void;
  /** 計算の途中の数値と状態を受け取る。区間の初めから、時刻の順に渡す */
  tick(glance: GlanceOf<T>): void;
  mark(state: StateOf<T>): void;
  /** 区間の記録が足された。受け取ったものの要約を、その記録に結び付ける */
  attach(record: HistoryRecord<T>, oldest: number): void;
  /** 受け取ったものを捨てる。計算を途中でやめたとき */
  drop(): void;
  /** 区間の記録の要約。始まりと操作の記録と、要約の無い記録は null */
  of(record: HistoryRecord<T>): Digest<T> | null;
}

/** `current` は、計算を始める記録を返す */
export function createDigests<T extends ReactorType>(plant: PlantOf<T>, current: () => HistoryRecord<T>): Digests<T> {
  const kept = new WeakMap<HistoryRecord<T>, Digest<T>>();
  let digester: Digester<T> | null = null;
  /** 落ち着いた条件が、いつから続いているか。始まりは釣り合っているので（DEF-04）、ずっと前から。操作をしたら、数え直す */
  const calmOf = (record: HistoryRecord<T>): number | null => (record.cause.kind === 'initial' ? -Infinity : (kept.get(record)?.calm ?? null));
  const now = (): Digester<T> => {
    if (digester !== null) return digester;
    const from = current();
    return (digester = createDigester<T>(plant, from.state, calmOf(from)));
  };
  return {
    open(from) {
      digester = createDigester<T>(plant, from, null); // 落ち着いた条件は、開いた所から数える
    },
    tick: (glance) => now().tick(glance),
    mark: (state) => now().mark(state.tick, inspect<T>(plant, state)),
    attach(record, oldest) {
      const digest = digester?.end();
      // いちばん古い記録は「始まり」に作り替えられていて、戻れない区間の要約を持たせない（1RA-04）
      if (digest && record.position > oldest) kept.set(record, digest);
      digester = null;
    },
    drop() {
      digester = null;
    },
    of: (record) => kept.get(record) ?? null,
  };
}
