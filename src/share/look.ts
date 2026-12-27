// 見え方（docs/architecture.md 5.6、SHR-03）。左の端が、初めの見え方。

/** 図。系統図・反応度・波形。大きく見ないものは、小さい図になる */
export const FIGURES = ['plant', 'reactivity', 'wave'] as const;
export type Figure = (typeof FIGURES)[number];

export interface Look {
  /** 大きく見る図 */
  readonly figure: Figure;
}
export const FIRST_LOOK: Look = Object.freeze({ figure: FIGURES[0] });
