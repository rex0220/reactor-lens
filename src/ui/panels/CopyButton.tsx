import { type RefObject, useEffect, useState } from 'react';
import type { Text } from '../../text';
import type { ExperimentHandle } from '../hooks/use-experiment';

/** 「コピーしました」を出しておく時間（ミリ秒） */
const NOTICE = 5000;

const Icon = ({ path }: { readonly path: string }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4 fill-none stroke-current stroke-[1.6]" strokeLinecap="round" strokeLinejoin="round">
    <path d={path} />
  </svg>
);
const LINK = 'M6.7 9.3a2.6 2.6 0 0 0 3.7 0l2.4-2.4a2.6 2.6 0 0 0-3.7-3.7l-1 1M9.3 6.7a2.6 2.6 0 0 0-3.7 0L3.2 9.1a2.6 2.6 0 0 0 3.7 3.7l1-1';
const CHECK = 'M3 8.5l3.3 3.3L13 5';

interface CopyButtonProps extends Pick<ExperimentHandle, 'copy'> {
  /** 長い計算の途中か。その間は押せない（5.5） */
  readonly isLocked: boolean;
  readonly text: Text;
  readonly ref: RefObject<HTMLButtonElement | null>;
}

/** 「URL をコピー」（SHR-01） */
export function CopyButton({ copy, isLocked, text, ref }: CopyButtonProps) {
  const { share: t } = text;
  /** 続けてコピーできた回数。知らせていなければ 0 */
  const [copied, setCopied] = useState(0);
  useEffect(() => {
    if (copied === 0) return;
    const timer = setTimeout(() => setCopied(0), NOTICE);
    return () => clearTimeout(timer);
  }, [copied]);

  const press = (): void => copy((isCopied) => setCopied((count) => (isCopied ? count + 1 : 0)));
  const isDone = copied !== 0;
  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-label={t.copy}
        title={isLocked ? text.controls.locked : t.copyNote}
        aria-disabled={isLocked || undefined}
        onClick={isLocked ? undefined : press}
        className={`rounded border border-line px-1.5 py-0.5 text-[0.8125rem] leading-5 font-semibold whitespace-nowrap not-aria-disabled:hover:bg-raised aria-disabled:cursor-not-allowed aria-disabled:text-faint ${isDone ? 'text-ok' : 'text-ink'}`}
      >
        {/* 狭い窓では、題名の行を 1 行に収めるため、印だけにする */}
        <span className="flex h-5 items-center min-[32rem]:hidden">
          <Icon path={isDone ? CHECK : LINK} />
        </span>
        {/* 2 つの文字を重ねて、長いほうの幅にそろえる。替えても、隣がずれない */}
        <span aria-hidden="true" className="grid text-center max-[32rem]:hidden">
          <span className={`[grid-area:1/1] ${isDone ? 'invisible' : ''}`}>{t.copy}</span>
          <span className={`[grid-area:1/1] ${isDone ? '' : 'invisible'}`}>{t.copied}</span>
        </span>
      </button>
      <span role="status" className="sr-only">
        {isDone ? t.copied : ''}
      </span>
    </>
  );
}
