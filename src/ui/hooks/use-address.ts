import { useEffect, useEffectEvent } from 'react';

// アドレスの `#` の後ろ（docs/architecture.md 5.12）。アドレスを読み書きするのは、このファイルだけ。

/** `#` の後ろの文字。何も書かれていなければ空 */
export const addressText = (): string => location.hash.replace(/^#/, '');

/** この画面を開いて、`text` の状態にする URL。`?` の後ろは、画面が読まないので、人に渡す URL に付けない */
export const addressWith = (text: string): string => `${location.origin}${location.pathname}#${text}`;

/** `#` の後ろを消す。読み直したときに、前に開いた状態へ戻らないようにする */
export function clearAddress(): void {
  if (location.hash !== '') history.replaceState(history.state, '', location.pathname + location.search);
}

/** 開いた後に `#` の後ろが変わったら、知らせる。`clearAddress()` では呼ばれない */
export function useAddressChange(onChange: (text: string) => void): void {
  const tell = useEffectEvent(() => onChange(addressText()));
  useEffect(() => {
    const listen = (): void => tell();
    addEventListener('hashchange', listen);
    return () => removeEventListener('hashchange', listen);
  }, []);
}
