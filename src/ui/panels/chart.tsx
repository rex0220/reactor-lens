import type { ReactNode } from 'react';
import type { Size } from '../hooks/use-size';

// 反応度の内訳と波形で使う、図の外枠（docs/architecture.md 5.8）。大きさは、置いた場所のピクセルのまま描く。

/** 文字の幅の見積もり（ピクセル）。漢字とかなは文字の大きさ、数字と英字はその 6 割 */
export const widthOf = (text: string, font: number): number => [...text].reduce((sum, letter) => sum + (letter > '\u2e80' ? font : font * 0.6), 0);
/** 文字の大きさ（ピクセル）。ブラウザーの文字の大きさの設定に合わせる */
export const fontFor = ({ rootText }: Size, pixels: number): number => (pixels * rootText) / 16;
/** 文字の縦の中央を、`y` に合わせるずれ */
export const middle = (font: number): number => font * 0.36;

interface ChartProps {
  readonly size: Size;
  readonly font: number;
  readonly label: string;
  readonly children: ReactNode;
}
export function Chart({ size: { width, height }, font, label, children }: ChartProps) {
  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} fontSize={font} className="block size-full fill-muted">
      {children}
    </svg>
  );
}

/** 図の下に書く、線や印の名前 */
export function Key({ color, isLine = true, isDashed = false, children }: { readonly color: string; readonly isLine?: boolean; readonly isDashed?: boolean; readonly children: ReactNode }) {
  const paint = `var(--color-${color})`;
  return (
    <span className="mr-2.5 inline-block">
      <span aria-hidden="true" className={`mr-1 inline-block rounded-full align-middle ${isLine ? 'h-0.75 w-3.5' : 'h-3 w-0.5'}`} style={isDashed ? { backgroundImage: `linear-gradient(90deg, ${paint} 40%, transparent 40% 60%, ${paint} 60%)` } : { backgroundColor: paint }} />
      {children}
    </span>
  );
}
