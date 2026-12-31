// 炉型ごとに違う計算の、まとまり（設計書 7.3）。区間・履歴・操作・外から来た状態は、これを通して使う
import type { ChangeOf, EnergyOf, EventOf, GlanceOf, HeatsOf, PlantOf, RangeEndOf, ReactorType, ReadingsOf, StateOf } from './kinds';

/** 計算できない理由（ENG-07）。中性子の式が解けないか、温度・流量・圧力が有限でない。流量と圧力は、0 以下も含む（設計書 5.3 の 3） */
export type Failure = 'neutron' | 'not-finite';

export interface TickResult<T extends ReactorType> {
  readonly state: StateOf<T>;
  readonly events: readonly EventOf<T>[];
  readonly heats: HeatsOf<T>;
}

/** 1 区間の、エネルギーの収支を付ける（PHY-07） */
export interface Ledger<T extends ReactorType> {
  /** 1 刻みの間に出入りした熱を足す */
  add(heats: HeatsOf<T>): void;
  /** 区間の初めと終わりの状態から、たまった熱と残りを求める */
  close(from: StateOf<T>, to: StateOf<T>): EnergyOf<T>;
}

/** 外から来た値の、まだ調べていない項目 */
export type Fields = Readonly<Record<string, unknown>>;
/** 炉型によらず調べ終えた項目 */
export interface Common<T extends ReactorType> {
  readonly tick: number;
  readonly neutron: number;
  readonly precursors: readonly number[];
  readonly decay: readonly number[];
  readonly scram: StateOf<T>['scram'];
  readonly applied: number;
}
/** 計算し直した値との、許す差（設計書 5.3 の 4）。温度は K、割合で表す値は、定格や全体を 1 とする。ほかの数は割合 */
export interface Tolerance {
  readonly temperature: number;
  readonly share: number;
  readonly relative: number;
  /** 崩壊熱の群に足す分。「時定数 ÷ 刻み」に掛ける（P96） */
  readonly rounding: number;
  /** スクラムの時刻（刻み） */
  readonly scram: number;
}

/** 外から来た状態の検査のうち、炉型ごとに違う所（SHR-02・SHR-04） */
export interface Restorer<T extends ReactorType> {
  /** 核分裂の出力と、遅発中性子・崩壊熱の群の、上の端。その原子炉にある、スクラムのわけ。計算し直した温度との、許す差（K）を、ふつうと変えるなら、それも */
  limitsOf(plant: PlantOf<T>): { readonly neutron: number; readonly group: number; readonly reasons: readonly unknown[]; readonly temperature?: number };
  /** 残りの項目を読む。1 つでも外れたら `null` */
  read(plant: PlantOf<T>, given: Fields, common: Common<T>): StateOf<T> | null;
  /** 範囲の端から、行き過ぎていないか */
  isWithinReach(plant: PlantOf<T>, state: StateOf<T>): boolean;
  /** 炉型ごとの項目が、許す差の中で同じか */
  isNear(a: StateOf<T>, b: StateOf<T>, tolerance: Tolerance): boolean;
  /** できごとがもう起きたかを決める値の、境のどちら側にいるか（AD-37） */
  sidesOf(plant: PlantOf<T>, state: StateOf<T>): readonly unknown[];
}

export interface Reactor<T extends ReactorType> {
  /** 釣り合った初めの状態（DEF-04） */
  initialState(plant: PlantOf<T>): StateOf<T>;
  /** 操作を入れる。効かない項目は入れない。時間は進まない */
  applyChange(state: StateOf<T>, change: ChangeOf<T>): StateOf<T>;
  /** スクラムの後なので入れない、予定の操作の項目（STP-08） */
  skippedIn(change: ChangeOf<T>): readonly string[];
  /** 計算の範囲の端に届いているか。届いていなければ `null` */
  rangeEnd(plant: PlantOf<T>, state: StateOf<T>): RangeEndOf<T> | null;
  /** 1 刻み進める。計算できなければ、理由を返す。渡した状態は書き換えない */
  advanceTick(plant: PlantOf<T>, state: StateOf<T>): TickResult<T> | Failure;
  inspect(plant: PlantOf<T>, state: StateOf<T>): ReadingsOf<T>;
  glanceAt(plant: PlantOf<T>, state: StateOf<T>): GlanceOf<T>;
  openLedger(plant: PlantOf<T>): Ledger<T>;
  /** 操作の項目ごとの、受け付ける値 */
  readonly accepts: Readonly<Record<string, (value: unknown) => boolean>>;
  /** 使えない操作なら、例外にする理由を返す */
  misuseOf(plant: PlantOf<T>, change: ChangeOf<T>): string | null;
  /** スクラムの後に、受け付けない操作か（STP-08） */
  isRefused(change: ChangeOf<T>): boolean;
  readonly restorer: Restorer<T>;
}
