import type { Plant, SectionLength } from '../engine';

// 見え方（docs/architecture.md 5.6・5.8・8.8、SHR-03）。初めの見え方は、左の端。起動の原子炉と、制御棒の自動の調整を計算する原子炉は、波形の組と横軸の長さが違う（9.8）。

/** 図。系統図・反応度・波形。大きく見ないものは、小さい図になる */
export const FIGURES = ['plant', 'reactivity', 'wave'] as const;
export type Figure = (typeof FIGURES)[number];
/** 波形に出す値の組。出力と反応度、温度と圧力（沸騰水型では、泡の割合と流量も）、キセノン、起動（10 倍ごとの目盛りの出力と、反応度）、自動の調整（水の温度と目標、制御棒の位置） */
export type Wave = 'power' | 'heat' | 'slow' | 'level' | 'rods';
/** 見え方を決めるのに使う、原子炉の項目 */
type Kind = Pick<Plant, 'slow' | 'startup' | 'rodControl'>;
/** その原子炉で選べる組。キセノンは計算する原子炉だけ、起動は起動の原子炉だけ、自動の調整は、それを計算する原子炉だけ（SHR-03、設計書 6.8・8.8・9.8） */
export const wavesOf = ({ slow, startup, rodControl }: Kind): readonly Wave[] =>
  startup !== null ? ['level', 'power', 'heat'] : [...(rodControl === null ? [] : (['rods'] as const)), 'power', 'heat', ...(slow === null ? [] : (['slow'] as const))];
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
export const FIRST_LOOK: Look = Object.freeze({ figure: FIGURES[0], wave: 'power', span: SPANS[0], tab: TABS[0] });
/** 起動の初めの見え方。1 分では、中性子が落ち着く様子も、10 倍ずつ増える様子も入らない（P79） */
const FIRST_STARTUP_LOOK: Look = Object.freeze({ ...FIRST_LOOK, wave: 'level', span: 3600 });
/** 自動の調整の初めの見え方。温度が落ち着くまでの 10 分か、夜と朝の 1 日が入る（9.8） */
const FIRST_AUTO_LOOK: Look = Object.freeze({ ...FIRST_LOOK, wave: 'rods', span: 600 });
const FIRST_AUTO_DAY_LOOK: Look = Object.freeze({ ...FIRST_AUTO_LOOK, span: 86_400 });
/** その原子炉の、初めの見え方（AD-55、9.8 の 4 つの種類）。同じ種類なら、同じ値 */
export function firstLookOf({ slow, startup, rodControl }: Kind): Look {
  if (startup !== null) return FIRST_STARTUP_LOOK;
  if (rodControl === null) return FIRST_LOOK;
  return slow === null ? FIRST_AUTO_LOOK : FIRST_AUTO_DAY_LOOK;
}
/**
 * 別の実験を選んだときの見え方。初めの見え方が違う種類の実験へ移ったら、波形の組と横軸の長さを、行き先の初めのものにする。
 * そうでなければ、そのまま引き継ぐ。行き先で選べない組だけは、初めのものにする。
 */
export function carryLook(look: Look, from: Kind, to: Kind): Look {
  const { wave, span } = firstLookOf(to);
  if (firstLookOf(from) !== firstLookOf(to)) return { ...look, wave, span };
  return wavesOf(to).includes(look.wave) ? look : { ...look, wave };
}
