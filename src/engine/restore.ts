// 外から来た状態の検査と、直前の記録とのつながり（SHR-01・SHR-02・SHR-04。設計書 5.3 の 3・4、7.6、AD-27）
import { DELAYED_GROUPS } from './constants';
import { withControls } from './controls';
import { deepFreeze } from './definition/compile';
import { fieldsOf, isPositive, isWithin, near, readGroups, similar, similarAll } from './fields';
import type { ChangeOf, PlantOf, ReactorType, StateOf } from './kinds';
import type { Tolerance } from './reactor';
import { initialState, inspect, reactorOf } from './reactors';
import { type Added, controlRecord, sectionRecord } from './record';
import { markAfter, SECTION_LENGTHS, startSection, type Watcher } from './section';

/** 時刻の上限（刻み）。約 158 年 */
export const LAST_TICK = 1e12;

/** スクラムのわけと時刻。`reasons` は、その原子炉にあるわけ。どちらかが外れたら `undefined` */
function readScram(value: unknown, tick: number, reasons: readonly unknown[]): { readonly reason: unknown; readonly tick: number } | null | undefined {
  if (value === null) return null;
  const { reason, tick: at } = fieldsOf(value);
  return reasons.includes(reason) && isWithin(at, 0, tick) ? { reason, tick: at } : undefined;
}

/** 読み出した値に、有限でない数が無いか */
const isFiniteAll = (value: unknown): boolean => (typeof value === 'object' && value !== null ? Object.values(value).every(isFiniteAll) : typeof value !== 'number' || Number.isFinite(value));

/**
 * 外から来た値を検査し、凍結した状態にする。1 つでも外れたら `null`。済んだ予定の操作の数は、時刻から求める。
 * 次の 1 刻みを計算できることまでを確かめる。その先がずっと計算できるとは限らない（AD-27）。
 */
export function restoreState<T extends ReactorType>(plant: PlantOf<T>, value: unknown): StateOf<T> | null {
  const { limitsOf, read, isWithinReach } = reactorOf<T>(plant).restorer;
  const limits = limitsOf(plant);
  const given = fieldsOf(value);
  const { type = plant.type, tick, neutron } = given; // 炉型は、共有 URL には書かない。実験で決まる
  if (type !== plant.type) return null;
  if (!Number.isSafeInteger(tick) || !isWithin(tick, 0, LAST_TICK)) return null;
  const precursors = readGroups(given.precursors, DELAYED_GROUPS.length, limits.group);
  const decay = readGroups(given.decay, plant.kinetics.decayGroups.length, limits.group);
  const scram = readScram(given.scram, tick, limits.reasons) as StateOf<T>['scram'] | undefined;
  if (!precursors || !decay || scram === undefined || !isPositive(neutron, limits.neutron)) return null;
  const applied = plant.schedule.filter((due) => due.tick < tick).length;
  const state = read(plant, given, { tick, neutron, precursors, decay, scram, applied });
  if (!state || !isWithinReach(plant, deepFreeze(state)) || !isFiniteAll(inspect<T>(plant, state))) return null;
  return startSection<T>(plant, state, 600).next(1)?.kind === 'cannot-compute' ? null : state;
}

const EXACT: Tolerance = { temperature: 0, share: 0, relative: 0, rounding: 0, scram: 0 };
/** `Math.exp` などの最後の桁は、ブラウザーで違うことがある */
const RECOMPUTED: Tolerance = { temperature: 1e-8, share: 1e-9, relative: 1e-9, rounding: 1e-15, scram: 1e-3 };

/**
 * 崩壊熱の群が、許す差の中で同じか。1 刻みに「刻み ÷ 時定数」ずつしか動かないので、ごく小さい量から育った群では、
 * 1 に近い数の最後の桁の丸めが、その逆数の倍に大きく見える（P96）
 */
const isDecayNear = <T extends ReactorType>({ kinetics, tickSeconds }: PlantOf<T>, a: readonly number[], b: readonly number[], { relative, rounding }: Tolerance): boolean =>
  a.length === b.length && kinetics.decayGroups.every(({ timeConstant }, i) => similar(a[i] as number, b[i] as number, relative + (rounding * timeConstant) / tickSeconds));

/** 2 つの状態が、許す差の中で同じか（設計書 5.3 の 4） */
function matches<T extends ReactorType>(plant: PlantOf<T>, a: StateOf<T>, b: StateOf<T>, tolerance: Tolerance): boolean {
  const { temperature, share, relative, scram } = tolerance;
  const controls: Readonly<Record<string, unknown>> = { ...b.controls };
  return (
    a.tick === b.tick &&
    a.applied === b.applied &&
    Object.entries(a.controls).every(([name, value]) => value === controls[name]) &&
    a.scram?.reason === b.scram?.reason &&
    near(a.scram?.tick ?? 0, b.scram?.tick ?? 0, scram) &&
    near(a.fuel, b.fuel, temperature) &&
    near(a.flow, b.flow, share) &&
    near(a.rod, b.rod, share) &&
    similar(a.neutron, b.neutron, relative) &&
    similar(a.pressure, b.pressure, relative) &&
    similar(a.boilingPressure, b.boilingPressure, relative) &&
    similarAll(a.precursors, b.precursors, relative) &&
    isDecayNear<T>(plant, a.decay, b.decay, tolerance) &&
    reactorOf<T>(plant).restorer.isNear(a, b, tolerance)
  );
}

/** 定義の初めの状態か。別の機械で作ったものは、最後の桁が違うことがある */
export const isStart = <T extends ReactorType>(plant: PlantOf<T>, state: StateOf<T>): boolean => matches<T>(plant, state, initialState<T>(plant), RECOMPUTED);

/** `before` から `state` までに変えた、操作の値。手動のスクラムだけは、ほかの操作と一緒に入らない */
function changeBetween<T extends ReactorType>(before: StateOf<T>, state: StateOf<T>): ChangeOf<T> {
  if (state.scram && !before.scram) return { scram: true } as ChangeOf<T>;
  const old: Readonly<Record<string, unknown>> = { ...before.controls };
  return Object.fromEntries(Object.entries(state.controls).filter(([name, value]) => old[name] !== value)) as ChangeOf<T>;
}

/**
 * 2 つの状態が、製品の 1 件の記録としてつながるなら、その記録を返す。つながらなければ `null`。
 * 同じ操作か 1 区間として計算し直して比べる。記録には、渡された `state` と、計算し直したできごとと収支を入れる。
 */
export function connect<T extends ReactorType>(plant: PlantOf<T>, before: StateOf<T>, state: StateOf<T>, watcher?: Watcher<T>): Added<T> | null {
  if (state.tick === before.tick) {
    const made = withControls<T>(plant, before, changeBetween<T>(before, state));
    return made.kind === 'changed' && matches<T>(plant, made.state, state, EXACT) ? { ...controlRecord<T>(made), state } : null;
  }
  // 途中で終わる区間は、どの長さでも同じ所で終わる（ENG-04）。だから、届くいちばん短い長さを、1 回だけ試す
  const length = state.tick > before.tick ? SECTION_LENGTHS.find((seconds) => markAfter(plant, before.tick, seconds) >= state.tick) : undefined;
  if (length === undefined) return null;
  // `state` の時刻で終わらない区間は、つながらない。そこまでで止め、長い目盛りの終わりまでは計算しない
  const made = startSection<T>(plant, before, length, watcher).next(state.tick - before.tick);
  if (made?.kind !== 'advanced') return null;
  const { sidesOf, limitsOf } = reactorOf<T>(plant).restorer;
  const { temperature = RECOMPUTED.temperature } = limitsOf(plant);
  // もう起きたスクラムの時刻は、計算し直さずに引き継ぐ値なので、差を許さない
  const tolerance: Tolerance = { ...RECOMPUTED, temperature, scram: before.scram ? 0 : RECOMPUTED.scram };
  // 値の差は小さくても、境をまたいでいれば、次の刻みで、同じできごとがもう一度起きるか、範囲の端の先まで計算できてしまう（AD-37）
  const sides = sidesOf(plant, state);
  return matches<T>(plant, made.state, state, tolerance) && sidesOf(plant, made.state).every((side, i) => side === sides[i]) ? { ...sectionRecord<T>(made), state } : null;
}
