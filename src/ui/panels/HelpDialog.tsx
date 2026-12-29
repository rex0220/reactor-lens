import { type KeyboardEvent, type PointerEvent, useEffect, useId, useRef, useState } from 'react';
import type { Language } from '../../text';
import { HELP_TABS, HELP_TEXTS, helpParts, type HelpSection, type HelpTab, type HelpTexts, README_URLS } from '../../text/help';

// 使い方の案内のダイアログ（HLP-01〜04、docs/architecture.md 5.13）。
// ブラウザーの `<dialog>` を `showModal()` で開く。後ろの操作を止めることと、Esc で閉じることは、ブラウザーに任せる。

/** 印の付いた文 */
function Marked({ text }: { readonly text: string }) {
  return helpParts(text).map(({ kind, text: part }, i) => {
    if (kind === 'text') return part;
    return (
      <strong key={i} className="font-semibold text-accent">
        {part}
      </strong>
    );
  });
}

/** 見出しと、名前と説明の並び。狭い窓では、名前の下に説明を置く */
const Section = ({ heading, rows, note }: HelpSection) => (
  <section className="mt-4 first:mt-0">
    <h3 className="mb-1.5 font-semibold text-muted">{heading}</h3>
    <dl>
      {rows.map(([name, text, look]) => (
        <div key={name} className="grid gap-x-4 border-t border-raised py-1.5 sm:grid-cols-[12rem_minmax(0,1fr)]">
          <dt className="font-semibold">
            <Marked text={name} />
          </dt>
          <dd>
            <Marked text={text} />
            {look === undefined ? null : (
              <p className="mt-0.5 text-muted">
                <Marked text={look} />
              </p>
            )}
          </dd>
        </div>
      ))}
    </dl>
    {note === undefined ? null : (
      <p className="mt-2 text-muted">
        <Marked text={note} />
      </p>
    )}
  </section>
);

/** 「はじめに」: 番号の付いた手順、補足、炉型ごとの実験の見どころ */
const Start = ({ start: { intro, before, steps, experiments, notes } }: Pick<HelpTexts, 'start'>) => (
  <>
    <p>
      <Marked text={intro} />
    </p>
    <p className="mt-2 mb-3 text-muted">
      <Marked text={before} />
    </p>
    {/* 印の無い並びを、並びとして読み上げないブラウザーがあるので、role を書く。番号は、並びの順で伝わる */}
    <ol role="list">
      {steps.map(([action, result], i) => (
        <li key={action} className="flex gap-3 border-t border-raised py-1.5">
          <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-raised font-semibold">
            {i + 1}
          </span>
          <div className="min-w-0">
            <p className="font-semibold">
              <Marked text={action} />
            </p>
            <p className="text-muted">
              <Marked text={result} />
            </p>
          </div>
        </li>
      ))}
    </ol>
    <ul className="mt-1 mb-5 list-disc border-t border-line pt-3 pl-5 text-muted">
      {notes.map((note) => (
        <li key={note}>
          <Marked text={note} />
        </li>
      ))}
    </ul>
    <Section {...experiments.pwr} />
    <Section {...experiments.bwr} />
  </>
);

/** タブの上でキーを押したときに、移るタブ。端では、反対の端へ回る。移らないキーなら undefined */
function tabAfter(tab: HelpTab, key: string): HelpTab | undefined {
  const at = HELP_TABS.indexOf(tab);
  if (key === 'ArrowRight') return HELP_TABS[(at + 1) % HELP_TABS.length];
  if (key === 'ArrowLeft') return HELP_TABS.at(at - 1);
  if (key === 'Home') return HELP_TABS[0];
  return key === 'End' ? HELP_TABS.at(-1) : undefined;
}

/** ダイアログの四角の外（後ろの幕）か。指とペンでは、離した出来事が、押した所の要素に届くので、要素では見分けられない */
function isOutside({ currentTarget, clientX, clientY }: PointerEvent<HTMLDialogElement>): boolean {
  const { left, right, top, bottom } = currentTarget.getBoundingClientRect();
  return clientX < left || clientX >= right || clientY < top || clientY >= bottom;
}

/** 読んでいた所: タブと、中身を上から送った量（ピクセル） */
export interface Reading {
  readonly tab: HelpTab;
  readonly top: number;
}
interface HelpDialogProps {
  readonly language: Language;
  /** 初めに見せる所 */
  readonly start: Reading;
  /** 閉じたら、1 回だけ呼ぶ。読んでいた所を渡す */
  readonly onClose: (reading: Reading) => void;
}

/** 使い方の案内。描かれたら開き、閉じたら onClose を呼ぶので、親が外す。 */
export function HelpDialog({ language, start, onClose }: HelpDialogProps) {
  const text = HELP_TEXTS[language];
  const id = useId();
  const [tab, setTab] = useState(start.tab);
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  /** 送った量。閉じた後は 0 と読めるので、送るたびに覚える */
  const top = useRef(start.top);
  /** 押した所も離した所も、四角の外だったか */
  const outside = useRef(false);
  const isFinished = useRef(false);

  useEffect(() => {
    const { current } = dialog;
    // StrictMode は、この処理を 2 回行う。後始末で閉じると、close が来て、親が外してしまう
    if (current === null || current.open) return;
    current.showModal();
    if (panel.current !== null) panel.current.scrollTop = top.current;
    current.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
  }, []);

  /** 閉じて、すぐに親に知らせる。close の出来事は後から届く */
  const finish = (): void => {
    if (isFinished.current) return;
    isFinished.current = true;
    // 送った直後は、scroll の出来事がまだ届いていないことがある。開いているうちに、いまの所を読む
    if (dialog.current?.open === true && panel.current !== null) top.current = panel.current.scrollTop;
    dialog.current?.close();
    onClose({ tab, top: top.current });
  };
  const moveByKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const next = tabAfter(tab, event.key);
    if (next === undefined) return;
    event.preventDefault();
    choose(next);
    event.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
  };
  const choose = (next: HelpTab): void => {
    if (next === tab) return;
    top.current = 0;
    setTab(next);
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}title`}
      // 大きさは、中身によらない。余白と枠は付けず、中の箱が全体を覆う（この要素の四角の外が、後ろの幕になる）
      className="m-auto h-[min(44rem,calc(100dvh-2rem))] max-h-none w-[min(56rem,calc(100vw-2rem))] max-w-none bg-transparent p-0 text-ink backdrop:bg-canvas/80"
      // cancel は Esc。close は、ほかの道で閉じたときに、親の状態だけが開いたまま残らないようにするため
      onCancel={finish}
      onClose={finish}
      onPointerDown={(event) => {
        if (event.isPrimary) outside.current = isOutside(event);
      }}
      onPointerUp={(event) => {
        if (event.isPrimary) outside.current &&= isOutside(event);
      }}
      onClick={(event) => {
        // 中で押して外で離したクリック（文字を選んだときなど）も、この要素に届く
        if (event.target === event.currentTarget && outside.current) finish();
      }}
    >
      {/* ふだん送るのは中身だけ。窓がとても低いときは、箱ごと送る */}
      <div className="flex h-full flex-col overflow-x-hidden overflow-y-auto overscroll-contain rounded-lg border border-line bg-panel text-sm leading-relaxed">
        <div className="flex shrink-0 items-center justify-between gap-3 py-2 pr-3 pl-4">
          <h2 id={`${id}title`} className="text-base font-bold">
            {text.title}
          </h2>
          <button type="button" aria-label={text.close} title={text.close} onClick={finish} className="size-7.5 shrink-0 rounded text-lg leading-none text-muted hover:bg-raised hover:text-ink">
            ×
          </button>
        </div>
        <div role="tablist" aria-label={text.tabList} className="flex shrink-0 flex-wrap gap-1 border-b border-line px-3 pb-2">
          {HELP_TABS.map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              id={`${id}${key}`}
              data-tab={key}
              aria-selected={key === tab}
              aria-controls={`${id}panel`}
              tabIndex={key === tab ? 0 : -1}
              onClick={({ currentTarget }) => {
                choose(key);
                // クリックではボタンにフォーカスが移らないブラウザーでも、続けて ← → で替えられるようにする
                currentTarget.focus();
              }}
              onKeyDown={moveByKey}
              className={`rounded px-2.5 py-1 font-semibold ${key === tab ? 'bg-raised text-ink shadow-[inset_0_-2px_0_var(--color-accent)]' : 'text-muted hover:bg-raised hover:text-ink'}`}
            >
              {text.tabs[key]}
            </button>
          ))}
        </div>
        {/* タブを替えたら、箱から作り直して、頭に戻す。キーボードでも送れるように、フォーカスを受ける */}
        <div
          key={tab}
          ref={panel}
          role="tabpanel"
          id={`${id}panel`}
          aria-labelledby={`${id}${tab}`}
          tabIndex={0}
          onScroll={({ currentTarget }) => {
            if (dialog.current?.open === true) top.current = currentTarget.scrollTop;
          }}
          className="scroll-pane min-h-32 flex-1 overscroll-contain px-4 wrap-anywhere py-3 focus-visible:-outline-offset-2"
        >
          {tab === 'start' ? <Start start={text.start} /> : text[tab].map((section) => <Section key={section.heading} {...section} />)}
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line px-4 py-2">
          <a href={README_URLS[language]} target="_blank" rel="noopener noreferrer" className="text-accent underline">
            {text.readme}
            <span className="sr-only">{` ${text.newTab}`}</span>
          </a>
          <button type="button" onClick={finish} className="ml-auto rounded border border-line px-3 py-1 font-semibold hover:bg-raised">
            {text.close}
          </button>
        </div>
      </div>
    </dialog>
  );
}
