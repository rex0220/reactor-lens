import type { Plant, SectionLength } from '../engine';

// 見え方（docs/architecture.md 5.6・5.8、SHR-03）。左の端が、初めの見え方。

/** 図。系統図・反応度・波形。大きく見ないものは、小さい図になる */
export const FIGURES = ['plant', 'reactivity', 'wave'] as const;
export type Figure = (typeof FIGURES)[number];
/** 波形に出す値の組。出力と反応度、温度と圧力（沸騰水型では、泡の割合と流量も）、キセノン */
const WAVES = ['power', 'heat', 'slow'] as const;
export type Wave = (typeof WAVES)[number];
/** その原子炉で選べる組。キセノンは、計算する原子炉だけ（SHR-03、設計書 6.8） */
export const wavesOf = ({ slow }: Pick<Plant, 'slow'>): readonly Wave[] => (slow === null ? WAVES.filter((wave) => wave !== 'slow') : WAVES);
/** 波形の横軸の長さ（秒）。1 分・10 分・1 時間・1 日・2 日 */
export const SPANS = [60, 600, 3600, 86_400, 172_800] as const;
export type Span = (typeof SPANS)[number];
/** 値の欄。値・組み替え・前と後・履歴 */
export const TABS = ['values', 'rebuild', 'compare', 'history'] as const;
export type Tab = (typeof TABS)[number];

export interface Look {
  /** 大きく見る図 */
  readonly figure: Figure;
  readonly wave: Wave;
  readonly span: Span;
  readonly tab: Tab;
}
/** 初めの、`Step` の 1 区間の長さ（秒） */
export const FIRST_LENGTH: SectionLength = 1;
export const FIRST_LOOK: Look = Object.freeze({ figure: FIGURES[0], wave: WAVES[0], span: SPANS[0], tab: TABS[0] });
