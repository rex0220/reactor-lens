import type { EventOf, HistoryRecord, PlantOf, ReactorType } from '../engine';
import type { Digest } from './digest';
import type { Happened } from './happenings';
import type { Headline, Story } from './topics';

// どちらの炉型の解説にも使うもの（docs/architecture.md 5.9・7.9）。

/** 解説する、続いた記録 */
export interface Told<T extends ReactorType = ReactorType> {
  readonly plant: PlantOf<T>;
  /** `records` の 1 つ前の記録。残っていなければ null */
  readonly before: HistoryRecord<T> | null;
  /** 古い順。ふつうは、いまの記録 1 件。`Run` の間は、前に書き換えてから後のすべて */
  readonly records: readonly [HistoryRecord<T>, ...HistoryRecord<T>[]];
  /** `records` の要約をつなげたもの。区間が無いか、分からなければ null */
  readonly digest: Digest<T> | null;
}

/** 本文の段落の数の上限 */
export const TOPICS = 3;
/** 並べるできごとの数の上限 */
export const EVENTS = 3;

/** 見出しに書く順 */
const MAJORS = ['range-end', 'scram', 'relief-open', 'rods-out'] as const satisfies readonly EventOf<ReactorType>['kind'][];

/** 記録の間に、時間が過ぎたか。操作だけなら過ぎていない */
export const hasPassed = <T extends ReactorType>({ before, records }: Told<T>): boolean => before !== null && before.state.tick < (records.at(-1) as HistoryRecord<T>).state.tick;

export function headlineOf<T extends ReactorType>(told: Told<T>): Headline<T> {
  const { before, records } = told;
  const { cause, state } = records.at(-1) as HistoryRecord<T>;
  if (before === null) return { kind: cause.kind === 'initial' ? 'start' : cause.kind === 'opened' ? 'opened' : 'oldest', tick: state.tick };
  if (!hasPassed(told)) return { kind: 'control', tick: state.tick };
  const events = records.flatMap((record) => record.events);
  const [major = null] = MAJORS.flatMap((kind) => events.filter((event) => event.kind === kind).slice(-1));
  return { kind: 'section', from: before.state.tick, to: state.tick, major };
}

/** スクラムのほかに、変えた値がある操作か。スクラムだけの予定の操作は、スクラムの段落に書く */
export const isChange = <T extends ReactorType>({ what }: Pick<Happened<T>, 'what'>): boolean => what.kind === 'control' || (what.kind === 'scheduled' && (what.skipped.length > 0 || Object.keys(what.change).some((key) => key !== 'scram')));

/** 次の予定の操作。始まりの記録に書く */
export function plannedNext<T extends ReactorType>({ schedule }: PlantOf<T>, { state }: HistoryRecord<T>): Happened<T> | null {
  const [next] = schedule;
  return next === undefined ? null : ({ what: { kind: 'scheduled', tick: next.tick, change: next.change, skipped: [] }, before: state.controls, state } as unknown as Happened<T>);
}

/** 話題と、話題に書いていないできごとから、解説を作る */
export function storyOf<T extends ReactorType>(told: Told<T>, topics: Story<T>['topics'], others: readonly Happened<T>[]): Story<T> {
  return { plant: told.plant, headline: headlineOf(told), topics, others: others.slice(-EVENTS), omitted: Math.max(others.length - EVENTS, 0) };
}
