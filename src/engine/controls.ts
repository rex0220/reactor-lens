// 手の操作（STP-07・STP-08・STP-15〜STP-17・STP-19。設計書 3.6・3.7・7.5・8.5・9.5）
import { deepFreeze } from './definition/compile';
import type { ChangeOf, PlantOf, ReactorType, StateOf } from './kinds';
import { checkPair, reactorOf } from './reactors';

export type ControlResult<T extends ReactorType = ReactorType> =
  /** `change` は、実際に変わった項目だけ */
  | { readonly kind: 'changed'; readonly state: StateOf<T>; readonly change: ChangeOf<T> }
  | { readonly kind: 'unchanged' }
  /** スクラムの後は、制御棒を動かせない（STP-08）。沸騰水型では、タービンの弁も（STP-16） */
  | { readonly kind: 'refused'; readonly reason: 'scrammed' };

/**
 * 操作の値を変える。時間は進まない。スクラムの後に、効かない操作を含む変更は、ほかの項目があっても、全体を受け付けない。
 * 知らない項目、型か範囲の違う値、`scram` とほかの操作の組、計算しない実験でのホウ素と自動の調整、その実験でかけられない負荷は、呼ぶ側の誤りなので例外にする。
 */
export function withControls<T extends ReactorType>(plant: PlantOf<T>, state: StateOf<T>, change: ChangeOf<T>): ControlResult<T> {
  checkPair(plant, state);
  const { accepts, misuseOf, isRefused, applyChange } = reactorOf<T>(plant);
  const given = Object.entries(change)
    .filter(([, value]) => value !== undefined)
    .map(([name, value]): [string, unknown] => [name, value === 0 ? 0 : value]); // -0 は 0 にそろえる
  for (const [name, value] of given) {
    if (!Object.hasOwn(accepts, name) || !accepts[name]?.(value)) throw new RangeError(`操作 ${name} に使えない値です: ${String(value)}`);
  }
  if (change.scram && given.length > 1) throw new RangeError('scram は、ほかの操作と一緒に渡せません');
  const misuse = misuseOf(plant, change);
  if (misuse !== null) throw new RangeError(misuse);
  if (state.scram && isRefused(change)) return { kind: 'refused', reason: 'scrammed' };

  const now: Readonly<Record<string, unknown>> = { ...state.controls };
  const isNew = ([name, value]: [string, unknown]): boolean => (name === 'scram' ? state.scram === null : now[name] !== value);
  const effective = Object.fromEntries(given.filter(isNew)) as ChangeOf<T>;
  if (Object.keys(effective).length === 0) return { kind: 'unchanged' };
  return deepFreeze({ kind: 'changed', state: applyChange(state, effective), change: effective } as const);
}
