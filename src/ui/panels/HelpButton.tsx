import { memo, type Ref, useImperativeHandle, useRef, useState } from 'react';
import type { SampleId } from '../../samples';
import type { Language } from '../../text';
import { HELP_TEXTS } from '../../text/help';
import { HelpDialog, type Reading } from './HelpDialog';

/** ほかの所から案内を開く口（AD-64） */
export interface HelpHandle {
  /** 実験の見どころの所で開く。閉じたら、押した `opener` にフォーカスを戻す（UI-34） */
  readonly openAt: (sample: SampleId, opener: HTMLElement) => void;
}
interface HelpButtonProps {
  readonly language: Language;
  readonly ref?: Ref<HelpHandle>;
}

/** 使い方の案内を開く `?`（HLP-01）。`Run` の間に案内を描き直さないように、`memo` で包む。渡すのは、言語と、替わらない `ref` だけにする。 */
export const HelpButton = memo(function HelpButton({ language, ref }: HelpButtonProps) {
  const button = useRef<HTMLButtonElement>(null);
  /** 案内を開いたボタン。`?` なら null */
  const opener = useRef<HTMLElement>(null);
  /** 開いている案内。`sample` は、初めに見せる実験。前に読んでいた所から見せるなら null */
  const [opened, setOpened] = useState<{ readonly sample: SampleId | null } | null>(null);
  /** 前に閉じたときに読んでいた所。ページを開いている間だけ覚える */
  const [reading, setReading] = useState<Reading & { readonly language: Language }>({ language, tab: 'start', top: 0 });
  const { open } = HELP_TEXTS[language];
  const openFrom = (from: HTMLElement | null, sample: SampleId | null): void => {
    opener.current = from;
    setOpened({ sample });
  };
  useImperativeHandle(ref, () => ({ openAt: (sample, from) => openFrom(from, sample) }), []);
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={open}
        aria-haspopup="dialog"
        title={open}
        onClick={() => openFrom(null, null)}
        className="w-7 rounded border border-line py-0.5 text-sm leading-5 font-bold text-ink hover:bg-raised"
      >
        ?
      </button>
      {opened === null ? null : (
        <HelpDialog
          language={language}
          sample={opened.sample}
          start={reading.language === language ? reading : { ...reading, top: 0 }}
          onClose={(now) => {
            setReading({ ...now, language });
            setOpened(null);
            // 開いている間に、見どころが消えることがある。無くなったボタンには、フォーカスを置けない
            const from = opener.current?.isConnected ? opener.current : button.current;
            from?.focus({ preventScroll: true });
          }}
        />
      )}
    </>
  );
});
