// 沸騰水型の制御棒。スクラムでも、ふだん動かすのと同じ棒を入れる（PHY-23。設計書 7.4、AD-42）

/** 棒の全長（フィート） */
const LENGTH = 12;
/** スクラムで動き始めてからの時間（s）と、動いた長さ（フィート）。NEA/NSC/DOC(2001)1 の表 5.3.5 */
const TRAVEL: readonly (readonly [seconds: number, feet: number])[] = [
  [0.12, 0],
  [0.16, 0.0935],
  [0.247, 0.5],
  [0.354, 1],
  [0.457, 1.5],
  [2.5, 10.2],
  [3.08, LENGTH],
];
/** 全部抜いてあった棒も、入り終わる時間（s） */
export const SCRAM_TIME = 3.08;

/** スクラムで棒が動き始めてから `seconds` 秒の間に、動ける長さ。全長を 1 とする */
export function travelIn(seconds: number): number {
  if (seconds >= SCRAM_TIME) return 1;
  let [fromTime, fromFeet] = [0, 0];
  if (seconds <= fromTime) return fromFeet;
  for (const [time, feet] of TRAVEL) {
    if (seconds < time) return (fromFeet + ((feet - fromFeet) * (seconds - fromTime)) / (time - fromTime)) / LENGTH;
    [fromTime, fromFeet] = [time, feet];
  }
  return 1;
}

/**
 * スクラムで入っていく棒の位置。`rod` は、動き始めてから `from` 秒の位置で、`to` 秒の位置を返す。
 * 入り終わる時間を過ぎたら、ちょうど 1 にする。足し算の丸めで、わずかに抜けたままにしない。
 */
export const rodAfter = (rod: number, from: number, to: number): number => (to >= SCRAM_TIME ? 1 : Math.min(rod + travelIn(to) - travelIn(from), 1));
