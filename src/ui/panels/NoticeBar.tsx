import { useEffect, useRef } from 'react';
import type { Text } from '../../text';
import type { Notice } from '../model/opened';
import { Button } from './Button';

function noticeText(notice: Notice, { gap, share: t }: Text): string {
  switch (notice.kind) {
    case 'problem':
      return `${t.problems[notice.problem]}${gap}${notice.isStart ? t.instead.start : t.instead.same}`;
    case 'dropped':
      return t.dropped;
    case 'beyond':
      return t.beyond;
    case 'manual':
      return t.manual;
  }
}

/** 手でコピーする URL。知らせが出るたびに、すぐコピーできるように、フォーカスを移して選んでおく。 */
function AddressField({ notice, label }: { readonly notice: Extract<Notice, { kind: 'manual' }>; readonly label: string }) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const { current } = field;
    if (current === null) return;
    current.focus();
    current.select(); // Chrome は、focus() の中で onFocus が選んだものを外す
    current.scrollLeft = 0; // 選ぶと終わりまで送られるので、URL の初めを見せる
  }, [notice]);
  return (
    <input
      ref={field}
      readOnly
      aria-label={label}
      value={notice.address}
      onFocus={({ target }) => target.select()}
      className="min-w-0 flex-[1_1_16rem] rounded border border-line bg-raised px-1.5 py-0.5 font-mono text-xs text-ink"
    />
  );
}

interface NoticeBarProps {
  readonly notice: Notice | null;
  readonly onClose: () => void;
  readonly text: Text;
}

/** 共有 URL の知らせ（docs/architecture.md 5.12）。無ければ、何も出さない */
export function NoticeBar({ notice, onClose, text }: NoticeBarProps) {
  if (notice === null) return null;
  return (
    <div className="notice flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-changed bg-panel px-2.5 py-1 text-[0.8125rem]">
      <p role="alert" className="min-w-0 flex-[1_1_12rem] text-changed">
        {noticeText(notice, text)}
      </p>
      {notice.kind === 'manual' ? <AddressField notice={notice} label={text.share.address} /> : null}
      <Button onClick={onClose}>{text.share.close}</Button>
    </div>
  );
}
