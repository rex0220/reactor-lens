// エンジンの公開 API（docs/architecture.md 3.7）。
//
// 純粋な TypeScript だけを置く。React・DOM・ブラウザーの API・時計・乱数を使わない（要件 ENG-01・ENG-02）。
export type * from './definition/types';
export { BORON_RANGE, CONTROL_RANGES, CORE_RANGES, FORMAT, parsePlant, type ParseResult, type Range, VERSION } from './definition/parse';
export { rodShare } from './constants';
export type { Change, Plant } from './definition/compile';
export type { SlowState, XenonRates } from './slow';
export { type Controls, initialState, type RangeEnd, type Scram, type ScramReason, type State } from './state';
export type { Failure, PlantEvent } from './tick';
export { advance, type Advance, type Energy, type Glance, isMajor, SECTION_LENGTHS, type SectionLength, type SectionRun, startSection, stateAt, type Watcher } from './section';
export { type ControlResult, withControls } from './controls';
export { inspect, type Readings } from './inspect';
export type { Cause, HistoryRecord } from './record';
export { LAST_TICK, restoreState } from './restore';
export { type Computation, createSession, DEFAULT_HISTORY_LIMIT, type Done, type Halt, type Interrupted, type Opening, type Session, type SessionOptions, type Stop } from './session';
