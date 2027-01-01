import { type RefObject, useLayoutEffect, useRef } from 'react';

/** 欄（panels/Panel.tsx）の中を送ったまま、`scene` が替わったら、初めから見せる。返すものを、中身のいちばん外に付ける */
export function useTop(scene: string): RefObject<HTMLDivElement | null> {
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const pane = body.current?.parentElement;
    if (pane) pane.scrollTop = 0;
  }, [scene]);
  return body;
}
