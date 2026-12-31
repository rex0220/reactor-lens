// 定義に書かない定数と、出典のある表・式（設計書 3.3、付録 A.1）。値は SI 単位。
import { MPA, toKelvin } from './units';

/** 1 秒の刻みの数。1 刻みは 5 ミリ秒（AD-01） */
export const TICKS_PER_SECOND = 200;

/** 遅発中性子の 1 つの群 */
export interface DelayedGroup {
  /** 遅発中性子の全体に対する割合。6 群の合計が 1 */
  readonly share: number;
  /** もとが減る速さ（1/s） */
  readonly decay: number;
}
/** 遅発中性子の 6 群（PHY-02）。Keepin、ウラン 235・熱中性子。LA-11534-T の表 E-I */
export const DELAYED_GROUPS: readonly DelayedGroup[] = [
  { share: 0.033, decay: 0.0124 },
  { share: 0.219, decay: 0.0305 },
  { share: 0.196, decay: 0.111 },
  { share: 0.395, decay: 0.301 },
  { share: 0.115, decay: 1.14 },
  { share: 0.042, decay: 3.01 },
];

/** 崩壊熱の 1 つの群 */
export interface DecayGroup {
  /** 長く定格で運転したときの熱の、定格の熱出力に対する割合 */
  readonly share: number;
  /** 時定数（s） */
  readonly timeConstant: number;
}
/** 崩壊熱の 9 群（PHY-03）。ANS-5.1（1973）の表に合わせたもの（設計書 付録 A.5） */
export const DECAY_GROUPS: readonly DecayGroup[] = [
  { share: 0.00996, timeConstant: 2 },
  { share: 0.0128, timeConstant: 15 },
  { share: 0.0164, timeConstant: 100 },
  { share: 0.00945, timeConstant: 600 },
  { share: 0.00665, timeConstant: 3_000 },
  { share: 0.00535, timeConstant: 15_000 },
  { share: 0.00275, timeConstant: 80_000 },
  { share: 0.00202, timeConstant: 600_000 },
  { share: 0.00233, timeConstant: 1e8 },
];

/** ごく弱い、一定の中性子の源（1/s）。定格の中性子の量を 1 とする（AD-13） */
export const NEUTRON_SOURCE = 1e-6;

/** スクラムしてからの時間（s）と、入った反応度の割合（PHY-06）。NEA/NSC/DOC(99)8 の表 5.3.2 */
const SCRAM_CURVE: readonly (readonly [seconds: number, share: number])[] = [
  [0, 0],
  [0.2, 0.0058],
  [0.3, 0.0099],
  [0.4, 0.0183],
  [0.6, 0.0529],
  [0.8, 0.1233],
  [1.0, 0.2141],
  [1.2, 0.3309],
  [1.4, 0.5075],
  [1.6, 0.7296],
  [1.8, 0.913],
  [2.0, 0.9926],
  [2.2, 0.9999],
  [2.3, 1],
];

/** 全部の棒が入り終わる時間（s） */
const SCRAM_END = 2.3;

/** 棒が落ち始めてから `seconds` 秒後に、スクラムの反応度の何割が入っているか。0〜1 */
export function scramShare(seconds: number): number {
  if (seconds >= SCRAM_END) return 1; // スクラムの後は、ほとんどの刻みがここで終わる
  let [fromTime, fromShare] = [0, 0];
  if (seconds <= fromTime) return fromShare;
  for (const [time, share] of SCRAM_CURVE) {
    if (seconds < time) return fromShare + ((share - fromShare) * (seconds - fromTime)) / (time - fromTime);
    [fromTime, fromShare] = [time, share];
  }
  return fromShare;
}

/** 動かす棒を `insertion`（0〜1）まで入れたとき、全体の効き目の何割が効くか。端で小さく、中ほどで大きい（PHY-06） */
export const rodShare = (insertion: number): number => insertion - Math.sin(2 * Math.PI * insertion) / (2 * Math.PI);

/** 沸点の式の基準の圧力（Pa） */
const BOILING_REFERENCE = 15.5 * MPA;
/** 水の沸点（K）。IAPWS-IF97 の値に合わせた式で、7〜18 MPa での差は 0.010 K 以下（設計書 3.3） */
export function boilingPoint(pressure: number): number {
  const x = Math.log(pressure / BOILING_REFERENCE);
  return toKelvin(344.7862694 + x * (80.54572559 + x * (7.68798873 - x * 0.43988558)));
}

/** 核分裂の出力がこれ以上なら、熱が出ているとみなす（STP-18・P80、AD-51）。定格を 1 とする */
export const HOT_POWER = 1e-4;
/** 起動の原子炉でかけられる負荷の、上の端（%。STP-17） */
export const STARTUP_LOAD_LIMIT = 10;

/** 自動の調整の原子炉でかけられる負荷（%。DEF-17）。15% より低い所では、自動の調整を使わない */
export const AUTO_LOAD_RANGE = { min: 15, max: 100 } as const;

/** 出力 0 で待つときの、1 次系の平均の温度（K）。557 °F。NRC の教材 1.2 節 */
export const NO_LOAD_TEMPERATURE = toKelvin(291.7);

/** 加圧器の蒸気の縮みにくさ（Pa）。体積の割合で割ると、圧力の変化になる。IF97 */
export const STEAM_STIFFNESS = 19.1 * MPA;
/** 圧力が 1 Pa 下がったとき、水 1 m³ が沸いて増える体積（m³）。IF97 */
export const FLASHING = 0.197 / MPA;
/** スプレーとヒーターが効き始める圧力と、全開・全力になる圧力（Pa）。NRC の教材 10.2 節 */
export const PRESSURE_CONTROL = { target: 15.5 * MPA, sprayFull: 16.03 * MPA, heaterFull: 15.34 * MPA } as const;

/** 弁を全開にしたタービンに通る熱の、定格に対する割合。蒸気の圧力が定格のとき */
export const TURBINE_VALVE_LIMIT = 1.1;
/** 2 次側の温度が 1 K 上がると、弁を通る蒸気が増える割合（1/K） */
export const TURBINE_FLOW_SLOPE = 0.0149;
/** スクラムした後に、タービンの弁を閉じる速さ（定格の負荷を 1 として、1/s。AD-11） */
export const TURBINE_TRIP_RATE = 2;

/** 計算の範囲の端（PHY-11）。加圧器の安全弁の圧力（Pa）と、加圧器に残る水か蒸気の体積（m³） */
export const PRESSURE_LIMIT = 17.34 * MPA;
export const VOLUME_LIMIT = 1;
