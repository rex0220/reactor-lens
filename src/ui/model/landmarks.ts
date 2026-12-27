import type { Change, PlantEvent, Session } from '../../engine';

// 残っている記録の、できごとと手の操作の控え（docs/architecture.md 5.8・5.10）。履歴の欄、「直前へ」、波形の印で使う。
// 履歴は 2 万件になりうるので、描くたびに全部は調べず、増えたぶんだけを足す。

/** 「直前へ」で選ぶできごと（UI-09）。逃がし弁が閉じたことは探さない */
export const LANDMARKS = ['scram', 'relief-open', 'range-end'] as const satisfies readonly PlantEvent['kind'][];
export type Landmark = (typeof LANDMARKS)[number];

/** できごとか、手の操作。`tick` は、起きた時刻（刻み） */
export type Happening = PlantEvent | { readonly kind: 'control'; readonly tick: number; readonly change: Change };
export interface Note {
  /** その記録の番号 */
  readonly position: number;
  readonly what: Happening;
}

export interface Notes {
  /** 古い順。変わらない間は、同じ値を返す */
  all(): readonly Note[];
  /** いまの記録から過去へ探し、いちばん近いできごとの、1 つ前の記録の番号を返す。無ければ null */
  before(kind: Landmark): number | null;
  /** いまの記録より後の控えを捨てる。後の記録が捨てられる前と、履歴を初めに戻した後に呼ぶ */
  forgetLater(): void;
}

export function createNotes(session: Session): Notes {
  let notes: readonly Note[] = [];
  /** ここまでの記録を調べた */
  let seen = session.oldest;

  const keep = (isKept: (note: Note) => boolean): void => {
    if (!notes.every(isKept)) notes = notes.filter(isKept);
  };
  const all = (): readonly Note[] => {
    const { oldest, latest } = session;
    if (seen === latest) return notes;
    const added: Note[] = [];
    // いちばん古い記録は、直前の記録が無いので数えない
    for (let position = Math.max(seen, oldest) + 1; position <= latest; position += 1) {
      const { cause, state, events } = session.record(position);
      // 手動のスクラムは、スクラムのできごとで足りる。ほかの操作と一緒には入らない（STP-07）
      if (cause.kind === 'control' && !cause.change.scram) added.push({ position, what: { kind: 'control', tick: state.tick, change: cause.change } });
      for (const what of events) added.push({ position, what });
    }
    seen = latest;
    if (added.length > 0) notes = [...notes, ...added];
    keep(({ position }) => position > oldest);
    return notes;
  };

  return {
    all,
    before(kind) {
      const { position: now } = session.current;
      const nearest = all().filter(({ position, what }) => position <= now && what.kind === kind).at(-1);
      return nearest === undefined ? null : nearest.position - 1;
    },
    forgetLater() {
      const { position: now } = session.current;
      seen = Math.min(seen, now);
      keep(({ position }) => position <= now);
    },
  };
}
