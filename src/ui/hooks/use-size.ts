import { useCallback, useState } from 'react';

export interface Size {
  readonly width: number;
  readonly height: number;
  /** ページの文字の大きさ（ピクセル）。ブラウザーの設定で大きくしていると、図の文字も大きくする */
  readonly rootText: number;
}

/** 置いた場所の大きさ（ピクセル）。まだ分からなければ null */
export function useSize(): readonly [size: Size | null, measure: (element: Element | null) => (() => void) | undefined] {
  const [size, setSize] = useState<Size | null>(null);
  const measure = useCallback((element: Element | null) => {
    if (element === null) return undefined;
    const observer = new ResizeObserver(() => {
      const { width, height } = element.getBoundingClientRect();
      const rootText = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setSize((before) => (before?.width === width && before.height === height && before.rootText === rootText ? before : { width, height, rootText }));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [size, measure];
}
