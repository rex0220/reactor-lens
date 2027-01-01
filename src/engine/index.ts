// エンジンの公開 API（docs/architecture.md 3.7・7.3）。
//
// 純粋な TypeScript だけを置く。React・DOM・ブラウザーの API・時計・乱数を使わない（要件 ENG-01・ENG-02）。
// 型の `T` は、炉型の名前。省けば、どちらの炉型でもよい値になる。加圧水型だけを扱う所は、pwr-only.ts から読み込む。
export type { Diagnostic } from './definition/types';
export { BWR_CONTROL_RANGES, BWR_CORE_RANGES } from './definition/bwr-ranges';
export { BORON_RANGE, CONTROL_RANGES, CORE_RANGES, loadRangeOf } from './definition/ranges';
export { FORMAT, parsePlant, type ParseResult, VERSION } from './definition/parse';
export type { Range } from './definition/shape';
/** 釣り合ったときの泡の割合。解説が、泡の割合の動きを、熱・流量・圧力に分けるのに使う（AD-46） */
export { balancedVoid } from './bwr/void';
/** 沸騰水型のスクラムで、棒が動ける長さ。解説が、もう動き始めたかを見分けるのに使う */
export { travelIn } from './bwr/rods';
export { rodShare } from './constants';
export type { Change, ChangeOf, Controls, ControlsOf, Energy, EnergyOf, EventOf, Glance, GlanceOf, Plant, PlantDefinition, PlantEvent, PlantOf, RangeEnd, RangeEndOf, ReactorType, Readings, ReadingsOf, State, StateOf } from './kinds';
export type { Failure } from './reactor';
export { readRodControl, type RodControlReadings } from './rod-control';
export type { SlowState, XenonRates } from './slow';
export { type Scram, type ScramReason, stageAt, type StartupStage } from './state';
export { type NoTenfold, readStartup, type StartupReadings } from './startup';
export { initialState, inspect, skippedIn } from './reactors';
export { advance, type Advance, isMajor, SECTION_LENGTHS, type SectionLength, type SectionRun, startSection, stateAt, type Watcher } from './section';
export { type ControlResult, withControls } from './controls';
export type { Cause, HistoryRecord } from './record';
export { isStart, LAST_TICK, restoreState } from './restore';
export { type Computation, createSession, DEFAULT_HISTORY_LIMIT, type Done, type Halt, type Interrupted, type Opening, type Session, type SessionOptions, type Stop } from './session';
