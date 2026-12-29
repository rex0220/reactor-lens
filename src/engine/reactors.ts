// 炉型を見て、計算を選ぶ所（設計書 7.3、AD-38）
import { BWR } from './bwr';
import type { ChangeOf, PlantOf, RangeEndOf, ReactorType, ReadingsOf, StateOf } from './kinds';
import { PWR } from './pwr';
import type { Reactor } from './reactor';

const REACTORS: { readonly [T in ReactorType]: Reactor<T> } = { pwr: PWR, bwr: BWR };

export const reactorOf = <T extends ReactorType>({ type }: { readonly type: T }): Reactor<T> => REACTORS[type];

/** 原子炉と状態の炉型が違えば、呼ぶ側の誤りなので例外にする */
export function checkPair(plant: { readonly type: ReactorType }, state: { readonly type: ReactorType }): void {
  if (plant.type !== state.type) throw new TypeError(`原子炉（${plant.type}）と状態（${state.type}）の炉型が違います`);
}

/** 釣り合った初めの状態（DEF-04） */
export const initialState = <T extends ReactorType>(plant: PlantOf<T>): StateOf<T> => reactorOf<T>(plant).initialState(plant);

/** 状態から読み出す値。画面に出す数値は、ここで求める（設計書 3.7） */
export function inspect<T extends ReactorType>(plant: PlantOf<T>, state: StateOf<T>): ReadingsOf<T> {
  checkPair(plant, state);
  return reactorOf<T>(plant).inspect(plant, state);
}

/** 計算の範囲の端に届いているか（PHY-11・PHY-24）。届いていなければ `null` */
export function rangeEnd<T extends ReactorType>(plant: PlantOf<T>, state: StateOf<T>): RangeEndOf<T> | null {
  checkPair(plant, state);
  return reactorOf<T>(plant).rangeEnd(plant, state);
}

/** この状態で入れると、スクラムの後なので効かない、操作の項目（STP-08・STP-16） */
export const skippedIn = <T extends ReactorType>(state: StateOf<T>, change: ChangeOf<T>): readonly string[] => (state.scram === null ? [] : reactorOf<T>(state).skippedIn(change));
