// 手の操作（STP-07・STP-08。設計書 3.6・3.7）
import { type Change, deepFreeze } from './definition/compile';
import { BORON_RANGE, CONTROL_RANGES } from './definition/parse';
import { applyChange, type State } from './state';
import { fromPercent } from './units';

export type ControlResult =
  /** `change` は、実際に変わった項目だけ */
  | { readonly kind: 'changed'; readonly state: State; readonly change: Change }
  | { readonly kind: 'unchanged' }
  /** スクラムの後は、制御棒を動かせない（STP-08） */
  | { readonly kind: 'refused'; readonly reason: 'scrammed' };

/** 項目ごとの、受け付ける値。数の範囲は、定義の予定の操作と同じで、割合は比、ホウ素の濃度は ppm で渡す */
const ACCEPTS: { readonly [K in keyof Change]-?: (value: unknown) => boolean } = {
  rod: isWithin(CONTROL_RANGES.rod),
  pumpSpeed: isWithin(CONTROL_RANGES.pumpSpeed),
  load: isWithin(CONTROL_RANGES.load),
  boron: (value) => typeof value === 'number' && value >= BORON_RANGE.min && value <= BORON_RANGE.max,
  pump: (value) => typeof value === 'boolean',
  autoScram: (value) => typeof value === 'boolean',
  scram: (value) => value === true,
};
function isWithin({ min, max }: { readonly min: number; readonly max: number }) {
  return (value: unknown): boolean => typeof value === 'number' && value >= fromPercent(min) && value <= fromPercent(max);
}

/**
 * 操作の値を変える。時間は進まない。スクラムの後に `rod` を含む変更は、ほかの項目があっても、全体を受け付けない。
 * 知らない項目、型か範囲の違う値、`scram` とほかの操作の組、計算しない実験でのホウ素は、呼ぶ側の誤りなので例外にする。
 */
export function withControls(state: State, change: Change): ControlResult {
  const given = Object.entries(change)
    .filter(([, value]) => value !== undefined)
    .map(([name, value]): [string, unknown] => [name, value === 0 ? 0 : value]); // -0 は 0 にそろえる
  for (const [name, value] of given) {
    if (!Object.hasOwn(ACCEPTS, name) || !ACCEPTS[name as keyof Change](value)) throw new RangeError(`操作 ${name} に使えない値です: ${String(value)}`);
  }
  if (change.scram && given.length > 1) throw new RangeError('scram は、ほかの操作と一緒に渡せません');
  if (change.boron !== undefined && state.slow === null) throw new RangeError('ホウ素を計算しない実験では、ホウ素を変えられません');
  if (state.scram && change.rod !== undefined) return { kind: 'refused', reason: 'scrammed' };

  const isNew = ([name, value]: [string, unknown]): boolean => (name === 'scram' ? state.scram === null : state.controls[name as keyof State['controls']] !== value);
  const effective: Change = Object.fromEntries(given.filter(isNew));
  if (Object.keys(effective).length === 0) return { kind: 'unchanged' };
  return deepFreeze({ kind: 'changed', state: applyChange(state, effective), change: effective } as const);
}
