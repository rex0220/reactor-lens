import type { StartupReadings } from '../engine';
import { multiple, tenfoldTime } from './format';
import type { Text } from './index';

// 起動の原子炉の読み出しを、字にする（docs/architecture.md 8.8）。

/** 倍率の数。後ろに「倍」を付ける前の字 */
export const multipleText = (value: number, { startup }: Text): string => multiple(value, startup.large).text;
/** 10 倍になるまでの時間か、出さないわけ。スクラムした後と、計算できないときは null */
export function tenfoldText({ tenfold }: Pick<StartupReadings, 'tenfold'>, { startup: { tenfold: t }, time }: Text): { readonly kind: 'time' | 'reason'; readonly text: string } | null {
  if (tenfold === null) return null;
  return typeof tenfold === 'number' ? { kind: 'time', text: tenfoldTime(tenfold, time, t.under).text } : { kind: 'reason', text: t.none[tenfold] };
}
