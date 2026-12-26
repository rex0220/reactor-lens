// エンジンの公開 API（docs/architecture.md 3.7）。
//
// 純粋な TypeScript だけを置く。React・DOM・ブラウザーの API・時計・乱数を使わない（要件 ENG-01・ENG-02）。
export type * from './definition/types';
export { FORMAT, parsePlant, type ParseResult, VERSION } from './definition/parse';
export type { Change, Plant } from './definition/compile';
export { type Controls, initialState, type RangeEnd, type Scram, type ScramReason, type State } from './state';
export type { Failure, PlantEvent } from './tick';
export { advance, type Advance, type Energy, isMajor, SECTION_LENGTHS, type SectionLength } from './section';
export { type ControlResult, withControls } from './controls';
export { inspect, type Readings } from './inspect';
export { type Cause, createSession, DEFAULT_HISTORY_LIMIT, type EventSearch, type Halt, type HistoryRecord, type Session, type Stop } from './session';
