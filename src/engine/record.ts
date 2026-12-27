// 履歴の 1 件（設計書 3.6、AD-18・AD-21）
import type { ControlResult } from './controls';
import type { Change } from './definition/compile';
import type { Advance, Energy } from './section';
import type { State } from './state';
import type { PlantEvent } from './tick';

/** その記録ができた理由。`opened` は、途中の状態から始めた記録。`change` は、実際に変わった操作の値 */
export type Cause = { readonly kind: 'initial' | 'opened' | 'section' } | { readonly kind: 'control'; readonly change: Change };

/** 履歴の 1 件。中まで凍結してあるので、外へそのまま渡せる。 */
export interface HistoryRecord {
  /** 初めの状態を 0 とする通し番号。古い記録を捨てても、振り直さない */
  readonly position: number;
  readonly cause: Cause;
  readonly state: State;
  /** この記録までの区間か、操作で起きたこと。いちばん古い記録では空 */
  readonly events: readonly PlantEvent[];
  /** 区間の収支。計算した区間の記録だけが持つ。いちばん古い記録では `null` */
  readonly energy: Energy | null;
}
/** 履歴に入れる前の、番号の無い記録 */
export type Added = Omit<HistoryRecord, 'position'>;

export const NO_EVENTS: readonly PlantEvent[] = Object.freeze([]);
const SECTION: Cause = Object.freeze({ kind: 'section' });

/** 1 区間の記録 */
export const sectionRecord = ({ state, events, energy }: Extract<Advance, { readonly kind: 'advanced' }>): Added => ({ cause: SECTION, state, events, energy });

/** 手の操作の記録。手動のスクラムのできごとは、ここに付ける（AD-21） */
export function controlRecord({ state, change }: Extract<ControlResult, { readonly kind: 'changed' }>): Added {
  const events = change.scram ? Object.freeze([Object.freeze({ kind: 'scram', tick: state.tick, reason: 'manual' } as const)]) : NO_EVENTS;
  return { cause: Object.freeze({ kind: 'control', change }), state, events, energy: null };
}
