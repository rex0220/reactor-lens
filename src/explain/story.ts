import type { EventOf, HistoryRecord, Plant, PlantOf, ReactorType, Readings } from '../engine';
import type { Digest } from './digest';
import type { Happened } from './happenings';
import type { Course } from './leg';
import type { Addition, HeatTopic, Headline, Point, PowerTopic, ReliefTopic, Story } from './topics';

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
  /** 臨界の棒の位置の見込みに使う、前に落ち着いた点（8.9）。起動の原子炉だけで、`findPast` で探す。無ければ、始めの点を使う */
  readonly past?: Point | null;
}

/** 本文の段落の数の上限 */
export const TOPICS = 3;
/** 並べるできごとの数の上限 */
export const EVENTS = 3;
/** 熱の行き先に書く大きさ。定格の 0.1%（3 MW） */
export const NOTABLE = 0.001;

/** 見出しに書く順 */
const MAJORS = ['range-end', 'scram', 'relief-open', 'rods-out', 'critical', 'rod-limit'] as const satisfies readonly EventOf<ReactorType>['kind'][];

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

/** 逃がし弁が、開いたか閉じたか。`isOpen` は、いま開いているか */
export function reliefTopics<T extends ReactorType>(happened: readonly Happened<T>[], isOpen: boolean): readonly ReliefTopic[] {
  const count = (kind: 'relief-open' | 'relief-close'): number => happened.filter(({ what }) => what.kind === kind).length;
  const [opened, closed] = [count('relief-open'), count('relief-close')];
  return opened + closed === 0 ? [] : [{ kind: 'relief', opened, closed, isOpen }];
}
/** 熱出力と反応度の動き。途中に山か谷があれば、2 つに分ける */
export function powerTopics<T extends ReactorType>({ extreme, legs }: Course<T>): readonly PowerTopic<T>[] {
  if (extreme === null) return [{ kind: 'power', leg: legs[0], extreme, half: null }];
  return [{ kind: 'power', leg: legs[0], extreme, half: 'before' }, { kind: 'power', leg: legs[1], extreme, half: 'after' }];
}
/**
 * 止まった後の熱。核分裂の熱が、定格の `NOTABLE` に届かなければ、書かない。
 * 起動の原子炉では、いまの熱出力に対する割合で決める。小さい出力で止めると、核分裂の熱のほうが、崩壊熱より大きいことがある（8.9）
 */
export function heatTopic({ rated, kinetics, startup }: Plant, { power, decayPower }: Pick<Readings, 'power' | 'decayPower'>): HeatTopic {
  const fission = power - decayPower;
  return { kind: 'heat', power, share: power / rated.power, fission: fission >= NOTABLE * (startup === null ? rated.power : power) ? fission : null, decay: kinetics.decayGroups.length === 0 ? null : decayPower };
}

/** 話題と、話題に書いていないできごとから、解説を作る */
export function storyOf<T extends ReactorType>(told: Told<T>, topics: Story<T>['topics'], others: readonly Happened<T>[], additions: readonly Addition[] = []): Story<T> {
  return { plant: told.plant, headline: headlineOf(told), topics, additions, others: others.slice(-EVENTS), omitted: Math.max(others.length - EVENTS, 0) };
}
