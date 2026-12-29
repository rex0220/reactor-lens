import type { ChangeOf, ControlsOf, EventOf, HistoryRecord, ReactorType, StateOf } from '../engine';

/** できごとか、手の操作。`tick` は、起きた時刻（刻み） */
export type Happening<T extends ReactorType = ReactorType> = EventOf<T> | { readonly kind: 'control'; readonly tick: number; readonly change: ChangeOf<T> };

/** 記録 1 件で起きたこと。手動のスクラムは、スクラムのできごとで足りる。ほかの操作と一緒には入らない（STP-07） */
export function happeningsOf<T extends ReactorType>({ cause, state, events }: Pick<HistoryRecord<T>, 'cause' | 'state' | 'events'>): readonly Happening<T>[] {
  return cause.kind === 'control' && !cause.change.scram ? [{ kind: 'control', tick: state.tick, change: cause.change }, ...events] : events;
}

/** 起きたことと、そのときの値を書くのに要るもの */
export interface Happened<T extends ReactorType = ReactorType> {
  readonly what: Happening<T>;
  /** 変える前の操作の値 */
  readonly before: ControlsOf<T>;
  /** その記録の状態 */
  readonly state: StateOf<T>;
}
/** 続いた記録で起きたことを、古い順に並べる。`before` は、初めの記録の 1 つ前 */
export const happenedIn = <T extends ReactorType>(before: HistoryRecord<T>, records: readonly HistoryRecord<T>[]): readonly Happened<T>[] =>
  records.flatMap((record, i) => happeningsOf<T>(record).map((what) => ({ what, before: (records[i - 1] ?? before).state.controls, state: record.state })));
