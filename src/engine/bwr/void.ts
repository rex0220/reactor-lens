// 炉心の泡の割合（PHY-17。設計書 7.4、AD-40）
import { MPA } from '../units';

/** 泡の計算の値 */
export interface Bubbles {
  /** 定格での、炉心の出口の蒸気の割合（重さ） */
  readonly exitQuality: number;
  /** 泡と水の速さの比 */
  readonly slip: number;
  /** 釣り合いの値を追いかける遅れ（s） */
  readonly delay: number;
  /** 圧力が 1 Pa 上がるときに、つぶれて減る割合 */
  readonly collapse: number;
}

// 水と蒸気の性質。どちらも、IAPWS-IF97 の値に合わせた式で、使えるのは 5.9〜8.7 MPa
/** 蒸気と水の密度の比。ずれは 0.00002 以下 */
export const densityRatio = (pressure: number): number => {
  const x = pressure / MPA - 7;
  return 0.0493686 + x * (0.00909716 + x * 0.000396217);
};
/** 炉心のうち、沸いている長さの割合。水を蒸気にする熱 ÷ 191 ℃ の給水を蒸気にする熱。ずれは 0.00011 以下 */
export const boilingShare = (pressure: number): number => {
  const x = pressure / MPA - 7;
  return 0.769066 + x * (-0.0279359 + x * 0.000653342);
};

/** これより小さい `k` では、引き算の桁が足りなくなるので、級数で求める */
const SMALL = 1e-3;

/** 炉心の出口の、蒸気の割合（重さ）。`heat` は水に伝わる熱、`flow` は再循環の流量。どちらも定格を 1 とする */
export const qualityAt = ({ exitQuality }: Bubbles, heat: number, flow: number): number => (exitQuality * Math.max(heat, 0)) / flow;

/** 釣り合ったときの、炉心の平均の泡の割合。沸き始めてから出口まで、蒸気の割合がまっすぐ増えるとして、高さで平均する */
export function balancedVoid(bubbles: Bubbles, heat: number, flow: number, pressure: number): number {
  const ratio = bubbles.slip * densityRatio(pressure);
  const k = (qualityAt(bubbles, heat, flow) * (1 - ratio)) / ratio;
  const average = k < SMALL ? k / 2 - (k * k) / 3 : 1 - Math.log1p(k) / k;
  return (boilingShare(pressure) * average) / (1 - ratio);
}
