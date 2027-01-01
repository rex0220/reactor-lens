import { helpParts } from '../../text/help';

/** 印（`[名前]`）の付いた文。画面にある名前を、目立たせる。案内と、見どころで使う */
export function Marked({ text }: { readonly text: string }) {
  return helpParts(text).map(({ kind, text: part }, i) => {
    if (kind === 'text') return part;
    return (
      <strong key={i} className="font-semibold text-accent">
        {part}
      </strong>
    );
  });
}
