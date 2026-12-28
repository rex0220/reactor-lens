// 炉型で分ける型（DEF-11・DEF-12。設計書 7.3、AD-38・AD-39）。型だけを置く。
//
// 炉型の名前（`type`）を持つのは、原子炉・状態・読み出しの 3 つ。ほかの値は、一緒に持っている状態の `type` から、炉型を決める。
import type { Energy as BwrEnergy, Glance as BwrGlance } from './bwr';
import type { Readings as BwrReadings } from './bwr/readings';
import type { Controls as BwrControls, RangeEnd as BwrRangeEnd, State as BwrState } from './bwr/state';
import type { Heats as BwrHeats, PlantEvent as BwrEvent } from './bwr/tick';
import type { BwrChange, BwrPlant } from './definition/bwr-compile';
import type { BwrDefinition } from './definition/bwr-types';
import type { Change as PwrChange, Plant as PwrPlant } from './definition/compile';
import type { PlantDefinition as PwrDefinition } from './definition/types';
import type { Readings as PwrReadings } from './inspect';
import type { Energy as PwrEnergy, Glance as PwrGlance } from './pwr';
import type { Controls as PwrControls, RangeEnd as PwrRangeEnd, State as PwrState } from './state';
import type { Heats as PwrHeats, PlantEvent as PwrEvent } from './tick';

/** 炉型ごとの、型の組 */
interface Kinds {
  readonly pwr: {
    readonly plant: PwrPlant;
    readonly state: PwrState;
    readonly readings: PwrReadings;
    readonly definition: PwrDefinition;
    readonly controls: PwrControls;
    readonly change: PwrChange;
    readonly event: PwrEvent;
    readonly rangeEnd: PwrRangeEnd;
    readonly heats: PwrHeats;
    readonly energy: PwrEnergy;
    readonly glance: PwrGlance;
  };
  readonly bwr: {
    readonly plant: BwrPlant;
    readonly state: BwrState;
    readonly readings: BwrReadings;
    readonly definition: BwrDefinition;
    readonly controls: BwrControls;
    readonly change: BwrChange;
    readonly event: BwrEvent;
    readonly rangeEnd: BwrRangeEnd;
    readonly heats: BwrHeats;
    readonly energy: BwrEnergy;
    readonly glance: BwrGlance;
  };
}

/** 炉型の名前。加圧水型か、沸騰水型 */
export type ReactorType = keyof Kinds;

// 1 つの炉型の値。`T` を省けば、どちらの炉型でもよい値になる。上の 2 つは、引数の `type` から `T` が決まる形にしてある
export type PlantOf<T extends ReactorType> = Kinds[T]['plant'] & { readonly type: T };
export type StateOf<T extends ReactorType> = Kinds[T]['state'] & { readonly type: T };
export type ReadingsOf<T extends ReactorType> = Kinds[T]['readings'];
export type ControlsOf<T extends ReactorType> = Kinds[T]['controls'];
export type ChangeOf<T extends ReactorType> = Kinds[T]['change'];
export type EventOf<T extends ReactorType> = Kinds[T]['event'];
export type RangeEndOf<T extends ReactorType> = Kinds[T]['rangeEnd'];
export type HeatsOf<T extends ReactorType> = Kinds[T]['heats'];
export type EnergyOf<T extends ReactorType> = Kinds[T]['energy'];
export type GlanceOf<T extends ReactorType> = Kinds[T]['glance'];

export type Plant = Kinds[ReactorType]['plant'];
export type State = Kinds[ReactorType]['state'];
export type Readings = Kinds[ReactorType]['readings'];
export type PlantDefinition = Kinds[ReactorType]['definition'];
export type Controls = Kinds[ReactorType]['controls'];
export type Change = Kinds[ReactorType]['change'];
export type PlantEvent = Kinds[ReactorType]['event'];
export type RangeEnd = Kinds[ReactorType]['rangeEnd'];
export type Energy = Kinds[ReactorType]['energy'];
export type Glance = Kinds[ReactorType]['glance'];
