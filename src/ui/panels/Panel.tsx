import type { ReactNode } from 'react';

interface PanelProps {
  readonly title: string;
  /** 見出しに書く文字。省くと `title` */
  readonly heading?: string;
  /** 見出しを、本文と同じ濃さで、終わりまで書くか */
  readonly isStrong?: boolean;
  /** 見出しの代わりに置く、選ぶ欄。見出しは読み上げだけに残す */
  readonly tools?: ReactNode;
  /** 見出しの右の端に置くもの。見出しの行に収まる高さにする */
  readonly action?: ReactNode;
  /** 並びでの場所（layout.css） */
  readonly area?: string;
  /** 入り切らないときに、中だけを送るか */
  readonly scrolls?: boolean;
  readonly children: ReactNode;
}

/** パネルの枠。見出しと中身を持つ、画面の 1 区画。 */
export function Panel({ title, heading = title, isStrong = false, tools, action, area = '', scrolls = false, children }: PanelProps) {
  const name = <h2 className={tools === undefined ? `text-[0.8125rem] leading-5 font-semibold ${isStrong ? 'text-ink' : 'truncate text-muted'}` : 'sr-only'}>{heading}</h2>;
  return (
    <section aria-label={title} className={`flex min-h-0 min-w-0 flex-col rounded-md border border-line bg-panel px-2.5 py-1.5 ${area}`}>
      {action === undefined ? (
        name
      ) : (
        // 文字を大きくした狭い窓では、並べると横にはみ出すので、次の行に送る
        <div className="flex items-start justify-between gap-x-2 max-[20rem]:flex-wrap">
          {name}
          {action}
        </div>
      )}
      {tools === undefined ? null : <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">{tools}</div>}
      <div className={`min-h-0 flex-1 ${scrolls ? 'scroll-pane' : ''}`}>{children}</div>
    </section>
  );
}
