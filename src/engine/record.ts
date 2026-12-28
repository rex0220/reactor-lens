// 履歴の 1 件（設計書 3.6、AD-18・AD-21）
import type { ControlResult } from './controls';
import type { ChangeOf, EnergyOf, EventOf, ReactorType, StateOf } from './kinds';
import type { Advance } from './section';

/** その記録ができた理由。`opened` は、途中の状態から始めた記録。`change` は、実際に変わった操作の値 */
export type Cause<T extends ReactorType = ReactorType> = { readonly kind: 'initial' | 'opened' | 'section' } | { readonly kind: 'control'; readonly change: ChangeOf<T> };

/** 履歴の 1 件。中まで凍結してあるので、外へそのまま渡せる。 */
export interface HistoryRecord<T extends ReactorType = ReactorType> {
  /** 初めの状態を 0 とする通し番号。古い記録を捨てても、振り直さない */
  readonly position: number;
  readonly cause: Cause<T>;
  readonly state: StateOf<T>;
  /** この記録までの区間か、操作で起きたこと。いちばん古い記録では空 */
  readonly events: readonly EventOf<T>[];
  /** 区間の収支。計算した区間の記録だけが持つ。いちばん古い記録では `null` */
  readonly energy: EnergyOf<T> | null;
}
/** 履歴に入れる前の、番号の無い記録 */
export type Added<T extends ReactorType = ReactorType> = Omit<HistoryRecord<T>, 'position'>;

export const NO_EVENTS: readonly never[] = Object.freeze([]);
const SECTION = Object.freeze({ kind: 'section' } as const);

/** 1 区間の記録 */
export const sectionRecord = <T extends ReactorType>({ state, events, energy }: Extract<Advance<T>, { readonly kind: 'advanced' }>): Added<T> => ({ cause: SECTION, state, events, energy });

/** 手の操作の記録。手動のスクラムのできごとは、ここに付ける（AD-21） */
export function controlRecord<T extends ReactorType>({ state, change }: Extract<ControlResult<T>, { readonly kind: 'changed' }>): Added<T> {
  const events = change.scram ? Object.freeze([Object.freeze({ kind: 'scram', tick: state.tick, reason: 'manual' }) as EventOf<T>]) : NO_EVENTS;
  return { cause: Object.freeze({ kind: 'control', change }), state, events, energy: null };
}
