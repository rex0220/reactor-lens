// 外から来た状態の検査と、直前の記録とのつながり（SHR-01・SHR-02・SHR-04。設計書 5.3 の 3・4、AD-27）
import { DELAYED_GROUPS, PRESSURE_LIMIT, VOLUME_LIMIT } from './constants';
import { withControls } from './controls';
import { type Change, deepFreeze, type Plant } from './definition/compile';
import { BORON_RANGE, CONTROL_RANGES } from './definition/parse';
import { inspect } from './inspect';
import { totalReactivity } from './kinetics';
import { steamVolume, waterVolume } from './pressurizer';
import { type Added, controlRecord, sectionRecord } from './record';
import { markAfter, SECTION_LENGTHS, startSection, type Watcher } from './section';
import type { SlowState } from './slow';
import { boilingMargin, type Controls, currentReactivity, initialState, type RangeEnd, rangeEnd, rodsOut, type Scram, type ScramReason, type State } from './state';
import { fromPcm, fromPercent, MPA } from './units';

type Fields = Readonly<Record<string, unknown>>;
const fieldsOf = (value: unknown): Fields => (typeof value === 'object' && value !== null ? (value as Fields) : {});
/** `min` 以上 `max` 以下の数か */
const isWithin = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && value >= min && value <= max;
const isPositive = (value: unknown, max: number): value is number => isWithin(value, Number.MIN_VALUE, max);
const isSwitch = (value: unknown): value is boolean => typeof value === 'boolean';

/** 時刻の上限（刻み）。約 158 年 */
export const LAST_TICK = 1e12;
const REASONS: readonly unknown[] = ['power', 'high-pressure', 'low-pressure', 'low-flow', 'manual'] satisfies ScramReason[];

/** 範囲の端から行き過ぎてよい幅と、いまの行き過ぎ。1 刻みで動いた最大の、10 倍ほど（付録 D.1） */
const OVERSHOOT: Readonly<Record<RangeEnd, readonly [room: number, amount: (plant: Plant, state: State) => number]>> = {
  prompt: [fromPcm(5), (plant, state) => totalReactivity(currentReactivity(plant, state)) - plant.kinetics.delayedFraction],
  boiling: [2, (plant, state) => -boilingMargin(plant, state)],
  fuel: [5, ({ fuelLimit }, { fuel }) => fuel - fuelLimit],
  pressure: [0.05 * MPA, (_, { pressure }) => pressure - PRESSURE_LIMIT],
  full: [0.1, (plant, { water }) => VOLUME_LIMIT - steamVolume(plant, water)],
  empty: [0.1, (plant, { water }) => VOLUME_LIMIT - waterVolume(plant, water)],
};

/** ホウ素の濃度か。上下の端を含む */
const isConcentration = (value: unknown): value is number => isWithin(value, BORON_RANGE.min, BORON_RANGE.max);

function readControls({ slow }: Plant, value: unknown): Controls | null {
  const { boron = null, ...others } = fieldsOf(value);
  if (slow ? !isConcentration(boron) : boron !== null) return null;
  const { rod, pump, pumpSpeed, load, autoScram } = others;
  const accepts = (name: keyof typeof CONTROL_RANGES, given: unknown): given is number => isWithin(given, fromPercent(CONTROL_RANGES[name].min), fromPercent(CONTROL_RANGES[name].max));
  return accepts('rod', rod) && isSwitch(pump) && accepts('pumpSpeed', pumpSpeed) && accepts('load', load) && isSwitch(autoScram) ? { rod, pump, pumpSpeed, load, autoScram, boron: boron as number | null } : null;
}

/** ヨウ素・キセノン・ホウ素の量。計算する実験に無いか、計算しない実験にあれば `undefined` */
function readSlow({ slow }: Plant, value: unknown = null): SlowState | null | undefined {
  if (!slow) return value === null ? null : undefined;
  const { iodine, xenon, boron } = fieldsOf(value);
  return isPositive(iodine, 10) && isPositive(xenon, 10) && isConcentration(boron) ? { iodine, xenon, boron } : undefined;
}

function readScram(value: unknown, tick: number): Scram | null | undefined {
  if (value === null) return null;
  const { reason, tick: at } = fieldsOf(value);
  return REASONS.includes(reason) && isWithin(at, 0, tick) ? { reason: reason as ScramReason, tick: at } : undefined;
}

/** `length` 個の、0 より大きく 10 以下の数。`every()` は抜けた要素を飛ばすので、先に写して埋める */
function readGroups(value: unknown, length: number): number[] | null {
  if (!Array.isArray(value) || value.length !== length) return null;
  const amounts: unknown[] = [...value];
  return amounts.every((amount): amount is number => isPositive(amount, 10)) ? amounts : null;
}

/** 読み出した値に、有限でない数が無いか */
const isFiniteAll = (value: unknown): boolean => (typeof value === 'object' && value !== null ? Object.values(value).every(isFiniteAll) : typeof value !== 'number' || Number.isFinite(value));

/**
 * 外から来た値を検査し、凍結した状態にする。1 つでも外れたら `null`。済んだ予定の操作の数は、時刻から求める。
 * 次の 1 刻みを計算できることまでを確かめる。その先がずっと計算できるとは限らない（AD-27）。
 */
export function restoreState(plant: Plant, value: unknown): State | null {
  const given = fieldsOf(value);
  const { tick, neutron, fuel, water, steamSide, flow, pressure, boilingPressure, reliefOpen, rod, load } = given;
  if (!Number.isSafeInteger(tick) || !isWithin(tick, 0, LAST_TICK)) return null;
  const precursors = readGroups(given.precursors, DELAYED_GROUPS.length);
  const decay = readGroups(given.decay, plant.kinetics.decayGroups.length);
  const controls = readControls(plant, given.controls);
  const slow = readSlow(plant, given.slow);
  const scram = readScram(given.scram, tick);
  if (!precursors || !decay || !controls || scram === undefined || slow === undefined || !isPositive(neutron, 10)) return null;
  const isTemperature = (kelvin: unknown): kelvin is number => isWithin(kelvin, 273.15, 3000);
  if (!isTemperature(fuel) || !isTemperature(water) || !isTemperature(steamSide) || !isPositive(flow, 2)) return null;
  if (!isWithin(pressure, MPA, 20 * MPA) || !isPositive(boilingPressure, pressure)) return null;
  const { pressurizer } = plant;
  if (!isSwitch(reliefOpen) || (reliefOpen ? pressure < pressurizer.reliefClose : pressure > pressurizer.reliefOpen)) return null;
  if (!isWithin(rod, 0, 1) || !isWithin(load, 0, fromPercent(CONTROL_RANGES.load.max))) return null;

  const applied = plant.schedule.filter((due) => due.tick < tick).length;
  const state: State = deepFreeze({ tick, neutron, precursors, decay, fuel, water, steamSide, flow, pressure, boilingPressure, reliefOpen, rod, load, scram, slow, applied, controls });
  if (Object.values(OVERSHOOT).some(([room, amount]) => !(amount(plant, state) <= room))) return null;
  if (!isFiniteAll(inspect(plant, state))) return null;
  return startSection(plant, state, 600).next(1)?.kind === 'cannot-compute' ? null : state;
}

/** 計算し直した値との、許す差（設計書 5.3 の 4）。温度は K、流量・棒・負荷は定格や全体を 1 とする。ほかの数は割合 */
interface Tolerance {
  readonly temperature: number;
  readonly share: number;
  readonly relative: number;
  /** スクラムの時刻（刻み） */
  readonly scram: number;
}
const EXACT: Tolerance = { temperature: 0, share: 0, relative: 0, scram: 0 };
/** `Math.exp` などの最後の桁は、ブラウザーで違うことがある */
const RECOMPUTED: Tolerance = { temperature: 1e-8, share: 1e-9, relative: 1e-9, scram: 1e-3 };

const amountsIn = ({ slow }: State): readonly number[] => (slow ? [slow.iodine, slow.xenon, slow.boron] : []);

function matches(a: State, b: State, { temperature, share, relative, scram }: Tolerance): boolean {
  const near = (x: number, y: number, room: number): boolean => Math.abs(x - y) <= room;
  const similar = (x: number, y: number): boolean => near(x, y, relative * Math.max(Math.abs(x), Math.abs(y)));
  const similarAll = (x: readonly number[], y: readonly number[]): boolean => x.length === y.length && x.every((value, i) => similar(value, y[i] as number));
  return (
    a.tick === b.tick &&
    a.reliefOpen === b.reliefOpen &&
    a.applied === b.applied &&
    (Object.keys(a.controls) as (keyof Controls)[]).every((name) => a.controls[name] === b.controls[name]) &&
    a.scram?.reason === b.scram?.reason &&
    near(a.scram?.tick ?? 0, b.scram?.tick ?? 0, scram) &&
    near(a.fuel, b.fuel, temperature) &&
    near(a.water, b.water, temperature) &&
    near(a.steamSide, b.steamSide, temperature) &&
    near(a.flow, b.flow, share) &&
    near(a.rod, b.rod, share) &&
    near(a.load, b.load, share) &&
    similar(a.neutron, b.neutron) &&
    similar(a.pressure, b.pressure) &&
    similar(a.boilingPressure, b.boilingPressure) &&
    similarAll(a.precursors, b.precursors) &&
    similarAll(a.decay, b.decay) &&
    similarAll(amountsIn(a), amountsIn(b))
  );
}

/** 定義の初めの状態か。別の機械で作ったものは、最後の桁が違うことがある */
export const isStart = (plant: Plant, state: State): boolean => matches(state, initialState(plant), RECOMPUTED);

/** `before` から `state` までに変えた、操作の値。手動のスクラムだけは、ほかの操作と一緒に入らない */
function changeBetween(before: State, state: State): Change {
  if (state.scram && !before.scram) return { scram: true };
  return Object.fromEntries(Object.entries(state.controls).filter(([name, value]) => before.controls[name as keyof Controls] !== value));
}

/**
 * できごとがもう起きたかを決める値の、境のどちら側にいるか（AD-37）。
 * 値の差は小さくても、境をまたいでいれば、次の刻みで、同じできごとがもう一度起きるか、範囲の端の先まで計算できてしまう。
 */
const sidesOf = (plant: Plant, state: State): readonly unknown[] => [
  rangeEnd(plant, state),
  Math.sign(state.rod - state.controls.rod), // 棒が着いたか
  ...(state.slow && state.controls.boron !== null ? [Math.sign(state.slow.boron - state.controls.boron), rodsOut(plant, currentReactivity(plant, state)) >= 0] : []),
];

/**
 * 2 つの状態が、製品の 1 件の記録としてつながるなら、その記録を返す。つながらなければ `null`。
 * 同じ操作か 1 区間として計算し直して比べる。記録には、渡された `state` と、計算し直したできごとと収支を入れる。
 */
export function connect(plant: Plant, before: State, state: State, watcher?: Watcher): Added | null {
  if (state.tick === before.tick) {
    const made = withControls(before, changeBetween(before, state));
    return made.kind === 'changed' && matches(made.state, state, EXACT) ? { ...controlRecord(made), state } : null;
  }
  // 途中で終わる区間は、どの長さでも同じ所で終わる（ENG-04）。だから、届くいちばん短い長さを、1 回だけ試す
  const length = state.tick > before.tick ? SECTION_LENGTHS.find((seconds) => markAfter(plant, before.tick, seconds) >= state.tick) : undefined;
  if (length === undefined) return null;
  // `state` の時刻で終わらない区間は、つながらない。そこまでで止め、長い目盛りの終わりまでは計算しない
  const made = startSection(plant, before, length, watcher).next(state.tick - before.tick);
  if (made?.kind !== 'advanced') return null;
  // もう起きたスクラムの時刻は、計算し直さずに引き継ぐ値なので、差を許さない
  const tolerance = before.scram ? { ...RECOMPUTED, scram: 0 } : RECOMPUTED;
  const sides = sidesOf(plant, state);
  return matches(made.state, state, tolerance) && sidesOf(plant, made.state).every((side, i) => side === sides[i]) ? { ...sectionRecord(made), state } : null;
}
