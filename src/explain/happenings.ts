import type { Change, Controls, HistoryRecord, PlantEvent, State } from '../engine/pwr-only';

/** できごとか、手の操作。`tick` は、起きた時刻（刻み） */
export type Happening = PlantEvent | { readonly kind: 'control'; readonly tick: number; readonly change: Change };

/** 記録 1 件で起きたこと。手動のスクラムは、スクラムのできごとで足りる。ほかの操作と一緒には入らない（STP-07） */
export function happeningsOf({ cause, state, events }: Pick<HistoryRecord, 'cause' | 'state' | 'events'>): readonly Happening[] {
  return cause.kind === 'control' && !cause.change.scram ? [{ kind: 'control', tick: state.tick, change: cause.change }, ...events] : events;
}

/** 起きたことと、そのときの値を書くのに要るもの */
export interface Happened {
  readonly what: Happening;
  /** 変える前の操作の値 */
  readonly before: Controls;
  /** その記録の状態 */
  readonly state: State;
}
/** 続いた記録で起きたことを、古い順に並べる。`before` は、初めの記録の 1 つ前 */
export const happenedIn = (before: HistoryRecord, records: readonly HistoryRecord[]): readonly Happened[] =>
  records.flatMap((record, i) => happeningsOf(record).map((what) => ({ what, before: (records[i - 1] ?? before).state.controls, state: record.state })));
