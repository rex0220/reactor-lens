// 反応度の内訳、中性子と遅発中性子、崩壊熱（PHY-01〜PHY-03・PHY-06。設計書 3.3、AD-02・AD-03）
import { rodShare, scramShare } from './constants';
import type { ImplicitStep, Kinetics, Plant } from './definition/compile';
import type { SlowReactivity } from './slow';

/** 反応度の 5 つの内訳（PHY-01・PHY-15）。始めの釣り合いを 0 とする（AD-06）。起動では、臨界を 0 とする（PHY-27）。キセノンとホウ素は、計算しない実験では 0 */
export interface ReactivityParts extends SlowReactivity {
  readonly rods: number;
  readonly doppler: number;
  readonly moderator: number;
}

/**
 * 制御棒の位置と 2 つの温度（K）から、反応度の内訳を求める。キセノンとホウ素の分は、求めたものを渡す。
 * `dropping` は、スクラムで棒が落ち始めてからの秒数。スクラムしていなければ `null`。`rod` は、そのとき止まった位置。
 */
export function reactivityParts({ reactivity, start }: Plant, rod: number, dropping: number | null, fuel: number, water: number, { xenon, boron }: SlowReactivity): ReactivityParts {
  const moved = reactivity.rodWorth * (rodShare(reactivity.zeroRod) - rodShare(rod));
  return {
    rods: dropping === null ? moved : moved + scramShare(dropping) * (-reactivity.scramWorth - moved),
    doppler: reactivity.doppler * (fuel - start.fuel),
    moderator: reactivity.moderator * (water - start.water),
    xenon,
    boron,
  };
}

/** 内訳の和。キセノンとホウ素が 0 のうちは、v1.0.0 と同じ 3 つの足し算のままにする（DEF-09） */
export function totalReactivity({ rods, doppler, moderator, xenon, boron }: ReactivityParts): number {
  const fast = rods + doppler + moderator;
  return xenon === 0 && boron === 0 ? fast : fast + xenon + boron;
}

type Group = ImplicitStep['groups'][number];
type DecayStep = Kinetics['decayGroups'][number];

interface Neutrons {
  /** 核分裂の出力。定格を 1 とする */
  readonly neutron: number;
  /** 遅発中性子のもと。6 群とも、定格を 1 とする */
  readonly precursors: readonly number[];
}

// ここから下は 1 刻みに何度も通るので、配列は `map` や `reduce` ではなく、写しを作ってループで書き換える（付録 C.3）

/** 陰的オイラー法を 1 回。`reactivity` は、幅の終わりの値。解けなければ `null` */
function implicitEuler({ gain, supply, returned, groups }: ImplicitStep, delayedFraction: number, from: Neutrons, reactivity: number): Neutrons | null {
  const divisor = 1 - gain * (reactivity - delayedFraction + returned);
  if (!(divisor > 0)) return null;
  let delayed = 0;
  for (let i = 0; i < groups.length; i += 1) delayed += (groups[i] as Group).emission * (from.precursors[i] as number);
  const neutron = (from.neutron + gain * delayed + supply) / divisor;
  const precursors = from.precursors.slice();
  for (let i = 0; i < groups.length; i += 1) {
    const group = groups[i] as Group;
    precursors[i] = ((precursors[i] as number) + group.gain * neutron) * group.keep;
  }
  return { neutron, precursors };
}

export interface NeutronStep extends Neutrons {
  /** 刻みの間の、平均の出力 */
  readonly mean: number;
}

/**
 * 中性子と遅発中性子を 1 刻み進める。反応度は、刻みの半分と終わりの合計（内訳の和）を渡す。
 * 1 回で進めた答えと、半分ずつ 2 回で進めた答えの差で、誤差を打ち消す（AD-02）。
 * 解けなければ `null`。切り上げて続けることはしない（AD-03）。
 */
export function advanceNeutrons({ delayedFraction, sourceBalance, whole, half }: Kinetics, from: Neutrons, halfway: number, end: number): NeutronStep | null {
  const once = implicitEuler(whole, delayedFraction, from, end + sourceBalance);
  const middle = implicitEuler(half, delayedFraction, from, halfway + sourceBalance);
  const twice = middle && implicitEuler(half, delayedFraction, middle, end + sourceBalance);
  if (!once || !middle || !twice) return null;
  const neutron = 2 * twice.neutron - once.neutron;
  if (!(neutron > 0 && Number.isFinite(neutron))) return null;
  const precursors = twice.precursors.slice();
  for (let i = 0; i < precursors.length; i += 1) precursors[i] = 2 * (precursors[i] as number) - (once.precursors[i] as number);
  return {
    neutron,
    precursors,
    mean: (from.neutron + 4 * middle.neutron + neutron) / 6,
  };
}

/** 崩壊熱の、定格の熱出力に対する割合。`decay` は、9 つの群の量（定格を 1 とする） */
export function decayHeat({ decayGroups }: Kinetics, decay: readonly number[]): number {
  let heat = 0;
  for (let i = 0; i < decayGroups.length; i += 1) heat += (decayGroups[i] as DecayStep).share * (decay[i] as number);
  return heat;
}

/** その瞬間の熱出力。定格を 1 とする。核分裂の出力とは別の値（P12） */
export const thermalPower = (kinetics: Kinetics, neutron: number, decay: readonly number[]): number => kinetics.promptShare * neutron + decayHeat(kinetics, decay);

/** 崩壊熱の群を 1 刻み進める。`mean` は、刻みの間の平均の出力。式で解くので、長い時間でも誤差がたまらない（AD-04） */
export function advanceDecay({ decayGroups }: Kinetics, decay: readonly number[], mean: number): number[] {
  const next = decay.slice();
  for (let i = 0; i < next.length; i += 1) next[i] = mean + ((next[i] as number) - mean) * (decayGroups[i] as DecayStep).keep;
  return next;
}
