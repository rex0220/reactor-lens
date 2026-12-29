import type { HistoryRecord, ReactorType, Session } from '../../engine';

// 「前と後」のために、記録とは別に覚えておくこと（docs/architecture.md 5.11、1RA-06）。
// 記録は書き換わらない値なので、上限で捨てられた後も、持っているだけで値も時刻も変わらない。

/** 「操作の前」とする記録と、そう決めたわけ: 押して選んだ、初めの予定の操作の時刻に着いた、始まり、共有 URL で途中から開いた履歴の始まり */
export interface Before<T extends ReactorType = ReactorType> {
  readonly kind: 'picked' | 'scheduled' | 'start' | 'opened';
  readonly record: HistoryRecord<T>;
}

export interface Memory<T extends ReactorType = ReactorType> {
  /** 「操作の前」。共有 URL で、初めの予定の操作より後から始まり、選んでもいなければ null */
  readonly before: Before<T> | null;
  /** 初めの手の操作の記録の番号。その記録が上限で捨てられた後も残る。操作していなければ null */
  readonly firstControl: number | null;
  /** いまの記録を「前」に選ぶ */
  pick(): void;
  /** 記録が足された後に呼ぶ */
  added(): void;
  /** いまの記録より後のものを忘れる。後の記録が捨てられる前に呼ぶ */
  forgetLater(): void;
  /** 履歴を初めに戻した後に呼ぶ */
  restart(): void;
}

export function createMemory<T extends ReactorType>(session: Session<T>): Memory<T> {
  /** 初めの予定の操作の時刻。無ければ、いつまでも着かない */
  const due = session.plant.schedule[0]?.tick ?? Infinity;
  let start: HistoryRecord<T>;
  let picked: HistoryRecord<T> | null;
  let reached: HistoryRecord<T> | null;
  let firstControl: number | null;

  const see = (record: HistoryRecord<T>): void => {
    // 同じ時刻に手の操作が続いても、着いたときの記録のままにする。予定の操作は、どれにもまだ入っていない（AD-15）
    if (record.state.tick === due) reached ??= record;
    if (record.cause.kind === 'control') firstControl ??= record.position;
  };
  const restart = (): void => {
    start = session.record(session.oldest);
    [picked, reached, firstControl] = [null, null, null];
    for (let position = session.oldest; position <= session.latest; position += 1) see(session.record(position));
  };
  restart();

  return {
    get before(): Before<T> | null {
      if (picked) return { kind: 'picked', record: picked };
      if (reached) return { kind: 'scheduled', record: reached };
      return start.state.tick < due ? { kind: start.cause.kind === 'initial' ? 'start' : 'opened', record: start } : null;
    },
    get firstControl() {
      return firstControl;
    },
    pick() {
      picked = session.current;
    },
    added: () => see(session.current),
    forgetLater() {
      const { position: now } = session.current;
      if (picked && picked.position > now) picked = null;
      if (reached && reached.position > now) reached = null;
      if (firstControl !== null && firstControl > now) firstControl = null;
    },
    restart,
  };
}
