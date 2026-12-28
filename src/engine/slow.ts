// 何時間もかけて変わる量: ヨウ素とキセノン、1 次系の水のホウ素（PHY-12〜PHY-15。設計書 6.4、AD-31・AD-32）
import type { Exchange, Plant, Slow } from './definition/compile';

/** 計算する実験だけが持つ、3 つの量 */
export interface SlowState {
  /** ヨウ素とキセノンの量。定格で釣り合ったときを 1 とする */
  readonly iodine: number;
  readonly xenon: number;
  /** ホウ素の濃度（ppm） */
  readonly boron: number;
}

/** キセノンの増減の 4 つの内訳（1/s）。どれも 0 以上で、上の 2 つが増える分、下の 2 つが減る分 */
export interface XenonRates {
  readonly fromIodine: number;
  readonly fromFission: number;
  readonly absorbed: number;
  readonly decayed: number;
}

/** キセノンとホウ素の反応度。始めからの変化で表す（PHY-15） */
export interface SlowReactivity {
  readonly xenon: number;
  readonly boron: number;
}
const NONE: SlowReactivity = Object.freeze({ xenon: 0, boron: 0 });

/** 出力 `power`（定格を 1 とする）で長く動かして、釣り合ったキセノンの量。ヨウ素の量は、出力と同じになる */
export const balancedXenon = ({ xenonDecay, burnup }: Pick<Slow, 'xenonDecay' | 'burnup'>, power: number): number => ((xenonDecay + burnup) * power) / (xenonDecay + burnup * power);

/** 計算しない実験では、どちらも 0 */
export function slowReactivity({ slow }: Pick<Plant, 'slow'>, now: SlowState | null): SlowReactivity {
  if (!slow || !now) return NONE;
  return { xenon: -slow.xenonWorth * (now.xenon - slow.start.xenon), boron: slow.boronWorth * (now.boron - slow.start.boron) };
}

export function xenonRates({ xenonDecay, burnup, iodineShare }: Slow, { iodine, xenon }: SlowState, neutron: number): XenonRates {
  // 定格で釣り合ったとき、増える分と減る分が等しくなる大きさ
  const gain = xenonDecay + burnup;
  return { fromIodine: gain * iodineShare * iodine, fromFission: gain * (1 - iodineShare) * neutron, absorbed: burnup * neutron * xenon, decayed: xenonDecay * xenon };
}

export interface SlowStep {
  readonly slow: SlowState;
  /** ホウ素の濃度が目標に着いた時刻。刻みの初めを 0、終わりを 1 とする。着かなければ `null` */
  readonly arrivedAt: number | null;
}

/** 1 刻み進める。`mean` は刻みの間の平均の出力、`goal` はホウ素の目標の濃度（ppm） */
export function advanceSlow(slow: Slow, tickSeconds: number, from: SlowState, mean: number, goal: number): SlowStep {
  // ヨウ素は、崩壊熱の群と同じく、式で解く。キセノンは、刻みの間のヨウ素の平均を使い、2 次の精度で進める
  const iodine = mean + (from.iodine - mean) * slow.iodineKeep;
  const { fromIodine, fromFission, absorbed, decayed } = xenonRates(slow, { ...from, iodine: (from.iodine + iodine) / 2 }, mean);
  const loss = slow.xenonDecay + slow.burnup * mean;
  const xenon = from.xenon + (fromIodine + fromFission - absorbed - decayed) * tickSeconds * (1 - (loss * tickSeconds) / 2);
  if (from.boron === goal) return { slow: { iodine, xenon, boron: goal }, arrivedAt: null };

  const reached = exchanged(goal < from.boron ? slow.dilution : slow.boration, from.boron);
  const isThere = goal < from.boron ? reached <= goal : reached >= goal;
  return { slow: { iodine, xenon, boron: isThere ? goal : reached }, arrivedAt: isThere ? (goal - from.boron) / (reached - from.boron) : null };
}
/** 水を 1 刻みぶん入れ替えた後の濃度。入れる水の濃度へ、指数関数で近づく */
const exchanged = ({ supply, keep }: Exchange, boron: number): number => supply + (boron - supply) * keep;
