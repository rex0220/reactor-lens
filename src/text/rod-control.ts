import type { PlantOf } from '../engine';
import { difference, fixed } from './format';

// 制御棒の自動の調整の決まりを、字にする（docs/architecture.md 9.8）。

/** 決まりの文に入れる字。差は ℃、速さは 1 分に動くポイント */
export interface RodRuleWords {
  readonly start: string;
  readonly stop: string;
  readonly slowTo: string;
  readonly slow: string;
  readonly fastFrom: string;
  readonly fast: string;
}
/** 原子炉に入っている決まり。それを計算しない原子炉では null */
export function rodRuleOf({ rodControl, reactivity }: PlantOf<'pwr'>): RodRuleWords | null {
  if (rodControl === null) return null;
  const gap = (kelvins: number): string => difference(kelvins, 2);
  const pace = (rate: number): string => fixed(rate * 60 * 100, 1);
  const { start, stop, slowTo, slowRate, fastFrom } = rodControl;
  return { start: gap(start), stop: gap(stop), slowTo: gap(slowTo), slow: pace(slowRate), fastFrom: gap(fastFrom), fast: pace(reactivity.rodRate) };
}
