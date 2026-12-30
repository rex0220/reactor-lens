import type { Text } from '../../text';
import { spoken } from '../../text/format';

/** 「7.7×10⁻⁸%」のような字に、読み上げの名前を付ける（設計書 8.8）。10 の何乗かが無ければ、字をそのまま出す */
export function Said({ children: written, text }: { readonly children: string; readonly text: Text }) {
  const name = spoken(written, text.startup.power);
  if (name === written) return written;
  // `relative` が無いと、読み上げだけの字が、送る欄の外へ出て、ページが長くなる
  return (
    <span className="relative">
      <span aria-hidden="true">{written}</span>
      <span className="sr-only">{name}</span>
    </span>
  );
}
