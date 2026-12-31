import type { Plant, PlantEvent, ReactorType, Session } from '../../engine';
import { type Happening, happeningsOf } from '../../explain';

// 残っている記録の、できごとと手の操作の控え（docs/architecture.md 5.8・5.10）。履歴の欄、「直前へ」、波形の印で使う。
// 履歴は 2 万件になりうるので、描くたびに全部は調べず、増えたぶんだけを足す。

/** 「直前へ」で選ぶできごと（UI-09）。逃がし弁が閉じたことは探さない */
const LANDMARKS = ['scram', 'relief-open', 'range-end'] as const satisfies readonly PlantEvent['kind'][];
/** 制御棒の自動の調整を計算する原子炉では、制御棒が端に着いたことも選べる（9.8） */
const AUTO_LANDMARKS = [...LANDMARKS, 'rod-limit'] as const satisfies readonly PlantEvent['kind'][];
export type Landmark = (typeof AUTO_LANDMARKS)[number];
/** その原子炉で選べるもの。並べる順 */
export const landmarksOf = ({ rodControl }: Pick<Plant, 'rodControl'>): readonly Landmark[] => (rodControl === null ? LANDMARKS : AUTO_LANDMARKS);

export interface Note<T extends ReactorType = ReactorType> {
  /** その記録の番号 */
  readonly position: number;
  readonly what: Happening<T>;
}

export interface Notes<T extends ReactorType = ReactorType> {
  /** 古い順。変わらない間は、同じ値を返す */
  all(): readonly Note<T>[];
  /** いまの記録から過去へ探し、いちばん近いできごとの、1 つ前の記録の番号を返す。無ければ null */
  before(kind: Landmark): number | null;
  /** いまの記録より後の控えを捨てる。後の記録が捨てられる前と、履歴を初めに戻した後に呼ぶ */
  forgetLater(): void;
}

export function createNotes<T extends ReactorType>(session: Session<T>): Notes<T> {
  let notes: readonly Note<T>[] = [];
  /** ここまでの記録を調べた */
  let seen = session.oldest;

  const keep = (isKept: (note: Note<T>) => boolean): void => {
    if (!notes.every(isKept)) notes = notes.filter(isKept);
  };
  const all = (): readonly Note<T>[] => {
    const { oldest, latest } = session;
    if (seen === latest) return notes;
    const added: Note<T>[] = [];
    // いちばん古い記録は、直前の記録が無いので数えない
    for (let position = Math.max(seen, oldest) + 1; position <= latest; position += 1) {
      for (const what of happeningsOf<T>(session.record(position))) added.push({ position, what });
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
