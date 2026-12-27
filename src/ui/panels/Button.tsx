import type { ReactNode, Ref } from 'react';

const TONES = {
  usual: 'border-line text-ink not-aria-disabled:hover:bg-raised',
  run: 'border-ok text-ok not-aria-disabled:hover:bg-ok/15',
  danger: 'border-error text-danger not-aria-disabled:hover:bg-error/15',
} as const;

interface ButtonProps {
  readonly onClick?: () => void;
  /** 欄に書いた値を送るボタンか。欄で Enter を押しても働く。押せないときに送らないことは、受け取る側で確かめる */
  readonly isSubmit?: boolean;
  /** 押せないか。`disabled` にすると、押したばかりのボタンからキーボードの位置が外れ、押せないわけも読めないので、`aria-disabled` にする */
  readonly disabled?: boolean;
  /** 目立たせる操作（Run とスクラム） */
  readonly tone?: keyof typeof TONES;
  /** 重ねると出す説明。名前だけでは働きが分かりにくいときと、押せないわけを書くときに付ける */
  readonly note?: string;
  readonly className?: string;
  readonly ref?: Ref<HTMLButtonElement>;
  readonly children: ReactNode;
}

/** 操作のボタン。形は Engine Lens にそろえる（UI-12）。 */
export function Button({ onClick, isSubmit = false, disabled = false, tone = 'usual', note, className = '', ref, children }: ButtonProps) {
  return (
    <button
      ref={ref}
      type={isSubmit ? 'submit' : 'button'}
      onClick={disabled ? undefined : onClick}
      aria-disabled={disabled || undefined}
      title={note}
      className={`rounded border px-2 py-1 text-sm font-semibold whitespace-nowrap aria-disabled:cursor-not-allowed aria-disabled:border-line aria-disabled:text-faint ${TONES[tone]} ${className}`}
    >
      {children}
    </button>
  );
}

interface Choice<T> {
  readonly key: T;
  readonly label: string;
  /** 重ねると出す説明 */
  readonly note?: string;
  /** 読み上げの名前。省くと `label` */
  readonly name?: string;
  /** 読み上げの名前の言語 */
  readonly lang?: string;
}

interface SegmentsProps<T> {
  readonly label: string;
  readonly choices: readonly Choice<T>[];
  /** いま選んであるもの */
  readonly current: T;
  readonly onChoose: (key: T) => void;
}

interface Action<T> extends Choice<T> {
  readonly disabled: boolean;
  readonly name: string;
}
const GROUP = 'flex max-w-full flex-wrap overflow-hidden rounded border border-line';
const PIECE = 'border-line px-1.5 text-[0.8125rem] leading-5.5 font-semibold whitespace-nowrap not-first:border-l focus-visible:-outline-offset-2';

/** 区切り線でつないだ、1 列のボタン。押すと働く。形は `Segments` と同じ */
export function Actions<T extends string>({ label, actions, onPress }: { readonly label: string; readonly actions: readonly Action<T>[]; readonly onPress: (key: T) => void }) {
  return (
    <div role="group" aria-label={label} className={GROUP}>
      {actions.map(({ key, label: text, note, name, disabled }) => (
        <button key={key} type="button" title={note} aria-label={name} aria-disabled={disabled || undefined} onClick={disabled ? undefined : () => onPress(key)} className={`${PIECE} ${disabled ? 'cursor-not-allowed text-faint' : 'text-ink hover:bg-raised'}`}>
          {text}
        </button>
      ))}
    </div>
  );
}

/** 区切り線でつないだ、1 列のボタン。1 つを選ぶ */
export function Segments<T extends string | number>({ label, choices, current, onChoose }: SegmentsProps<T>) {
  return (
    <div role="group" aria-label={label} className={GROUP}>
      {choices.map(({ key, label: text, note, name, lang }) => (
        <button
          key={key}
          type="button"
          title={note}
          aria-label={name}
          lang={lang}
          aria-pressed={key === current}
          onClick={() => onChoose(key)}
          className={`${PIECE} ${key === current ? 'bg-here/20 text-here underline underline-offset-4' : 'text-ink hover:bg-raised'}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
