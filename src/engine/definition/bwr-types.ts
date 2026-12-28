// 沸騰水型の定義 JSON の形（設計書 7.3）。単位は、加圧水型（types.ts）と同じ
import type { CoreDefinition, StartDefinition } from './types';

export interface BwrCoreDefinition extends Omit<CoreDefinition, 'filmShare' | 'moderator'> {
  /** ボイド係数（pcm/%）。正の値も使える（DEF-13） */
  readonly void: number;
  /** 定格での、炉心の出口の蒸気の割合（重さの %） */
  readonly exitQuality: number;
  /** 泡と水の速さの比 */
  readonly slip: number;
  /** 泡の割合が、釣り合いの値を追いかける遅れ（秒） */
  readonly voidDelay: number;
  /** 圧力が 1 MPa 上がるときに、つぶれて減る泡の割合の、いまの泡の割合に対する比 */
  readonly voidCollapse: number;
}

/** 制御棒。スクラムでも同じ棒を入れるので、スクラムの効き目は別に持たない（AD-42） */
export interface BwrRodsDefinition {
  readonly worth: number;
  readonly strokeTime: number;
}

export interface VesselDefinition {
  readonly pressure: number;
  /** 沸いている水の重さ（t）と、蒸気の体積（m³） */
  readonly water: number;
  readonly steam: number;
  /** 蒸気と水の圧力の差が縮まる時間（秒） */
  readonly mixing: number;
  /** 逃がし弁の、全開のときの蒸気（定格の %）、開き始める圧力と全開になる圧力 */
  readonly reliefFlow: number;
  readonly reliefOpen: number;
  readonly reliefFull: number;
}

export interface RecirculationDefinition {
  /** 流量を変える速さ（% / 秒） */
  readonly rate: number;
}

export interface TurbineDefinition {
  /** 弁の開きが 0% から 100% になる圧力の幅（MPa） */
  readonly band: number;
  /** 圧力の調整が弁を動かす遅れ（秒）、手で動かす速さ（% / 秒）、開きの上の端（%） */
  readonly valveDelay: number;
  readonly valveRate: number;
  readonly valveMax: number;
  /** 復水器への弁が通せる蒸気（定格の %） */
  readonly bypass: number;
  readonly electric: number;
}

export interface BwrTripsDefinition {
  readonly power: number;
  readonly highPressure: number;
}

/** 操作の変更（STP-15）。書いた項目だけを変える */
export interface BwrControlChange {
  readonly rod?: number;
  /** 再循環の流量の目標（%） */
  readonly flow?: number;
  /** タービンの弁の開き（%）。`null` なら、圧力の調整にまかせる（AD-44） */
  readonly valve?: number | null;
  readonly autoScram?: boolean;
  readonly scram?: true;
}

export interface BwrDefinition {
  readonly name: string;
  readonly core: BwrCoreDefinition;
  readonly rods: BwrRodsDefinition;
  readonly vessel: VesselDefinition;
  readonly recirculation: RecirculationDefinition;
  readonly turbine: TurbineDefinition;
  readonly trips: BwrTripsDefinition;
  readonly start: StartDefinition;
  readonly schedule: readonly { readonly at: number; readonly set: BwrControlChange }[];
}
