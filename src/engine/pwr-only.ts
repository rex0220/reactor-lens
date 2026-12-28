// 加圧水型だけを扱う所の入口（設計書 7.3）。関数は index.ts と同じで、型だけを、加圧水型のものに絞る。
//
// 画面・解説・共有 URL は、沸騰水型を足すまで（7.13 の 3・4）、ここから読み込む。足した所から、index.ts に戻す。
import * as Engine from './index';
import type { ChangeOf, ControlsOf, EnergyOf, EventOf, GlanceOf, PlantOf, RangeEndOf, ReadingsOf, StateOf } from './kinds';
import type { PlantDefinition as PwrDefinition } from './definition/types';

export * from './index';
export type { ControlChange } from './definition/types';

export type ParseResult = Exclude<Engine.ParseResult, { readonly ok: true }> | { readonly ok: true; readonly plant: Plant };
/** 加圧水型の定義を読む。沸騰水型の定義を渡すのは、呼ぶ側の誤りなので例外にする */
export function parsePlant(input: unknown): ParseResult {
  const result = Engine.parsePlant(input);
  if (!result.ok) return result;
  const { plant } = result;
  if (plant.type !== 'pwr') throw new TypeError('沸騰水型の定義は、ここでは読めません');
  return { ok: true, plant };
}

export type Plant = PlantOf<'pwr'>;
export type State = StateOf<'pwr'>;
export type Readings = ReadingsOf<'pwr'>;
export type PlantDefinition = PwrDefinition;
export type Controls = ControlsOf<'pwr'>;
export type Change = ChangeOf<'pwr'>;
export type PlantEvent = EventOf<'pwr'>;
export type RangeEnd = RangeEndOf<'pwr'>;
export type Energy = EnergyOf<'pwr'>;
export type Glance = GlanceOf<'pwr'>;

export type Advance = Engine.Advance<'pwr'>;
export type SectionRun = Engine.SectionRun<'pwr'>;
export type Watcher = Engine.Watcher<'pwr'>;
export type ControlResult = Engine.ControlResult<'pwr'>;
export type Cause = Engine.Cause<'pwr'>;
export type HistoryRecord = Engine.HistoryRecord<'pwr'>;
export type Done = Engine.Done<'pwr'>;
export type Halt = Engine.Halt<'pwr'>;
export type Stop = Engine.Stop<'pwr'>;
export type Opening = Engine.Opening<'pwr'>;
export type Session = Engine.Session<'pwr'>;
export type SessionOptions = Engine.SessionOptions<'pwr'>;
