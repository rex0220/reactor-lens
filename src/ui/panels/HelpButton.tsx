import { memo, useRef, useState } from 'react';
import type { Language } from '../../text';
import { HELP_TEXTS } from '../../text/help';
import { HelpDialog, type Reading } from './HelpDialog';

/** 使い方の案内を開く `?`（HLP-01）。`Run` の間に案内を描き直さないように、`memo` で包む。渡すのは言語だけにする。 */
export const HelpButton = memo(function HelpButton({ language }: { readonly language: Language }) {
  const button = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  /** 前に閉じたときに読んでいた所。ページを開いている間だけ覚える */
  const [reading, setReading] = useState<Reading & { readonly language: Language }>({ language, tab: 'start', top: 0 });
  const { open } = HELP_TEXTS[language];
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={open}
        aria-haspopup="dialog"
        title={open}
        onClick={() => setIsOpen(true)}
        className="w-7 rounded border border-line py-0.5 text-sm leading-5 font-bold text-ink hover:bg-raised"
      >
        ?
      </button>
      {isOpen ? (
        <HelpDialog
          language={language}
          start={reading.language === language ? reading : { ...reading, top: 0 }}
          onClose={(now) => {
            setReading({ ...now, language });
            setIsOpen(false);
            button.current?.focus({ preventScroll: true });
          }}
        />
      ) : null}
    </>
  );
});
