import { type KeyboardEvent, useId, useState } from 'react';
import { BORON_GOALS } from '../../share/experiment';
import { readBoron, type Text, writeBoron } from '../../text';
import { fixed } from '../../text/format';
import type { PlayerHandle } from '../hooks/use-player';
import type { Player } from '../model/player';

/** ボタン 1 回で足し引きする濃度（ppm） */
const STEP = 10;
/** 欄に書いてよい文字の数 */
const LONGEST = 8;
const BUTTON = 'rounded border border-line px-1.5 leading-5.5 font-semibold text-ink not-aria-disabled:hover:bg-raised aria-disabled:cursor-not-allowed aria-disabled:text-faint';

/** 打っている途中の文字。どの原子炉の、どの目標の上に打ったか */
interface Typed {
  readonly written: string;
  readonly player: Player;
  readonly goal: number;
}

interface BoronFieldProps extends Pick<PlayerHandle<'pwr'>, 'player' | 'act'> {
  readonly disabled: boolean;
  /** 動かせないわけ */
  readonly reason?: string | undefined;
  readonly text: Text;
}

/**
 * ホウ素の、いまの濃度と、目標の数の欄（UI-16、設計書 6.8）。計算しない原子炉では出さない。
 * 読める数を打つと、つまみをつかんでいる間と同じ「決まっていない値」になり、Enter か、欄を離れた 0.3 秒後に、記録にする。
 */
export function BoronField({ player, act, disabled, reason, text: { controls: t } }: BoronFieldProps) {
  const id = useId();
  const [typed, setTyped] = useState<Typed | null>(null);
  const { draft, record, shown } = player;
  const goal = record.state.controls.boron;
  // 押せなくなったら、打っている途中の文字は捨てる（2RB-05）
  if (disabled && typed !== null) setTyped(null);
  if (goal === null || shown.state.slow === null) return null;

  const value = draft?.key === 'boron' ? draft.value : goal;
  const reading = typed === null ? null : readBoron(typed.written);
  // 読める数なら、決まっていない値が残っている間だけ、打った文字のまま出す。読めない数なら、記録の目標が変わるまで
  const isTyping = typed !== null && typed.player === player && (reading === null ? typed.goal === goal : draft?.key === 'boron');
  const isWrong = isTyping && reading === null;
  const range = [fixed(BORON_GOALS.min, 0), fixed(BORON_GOALS.max, 0)] as const;

  const write = (written: string): void => {
    setTyped({ written, player, goal });
    const next = readBoron(written);
    act((p) => (next === null ? p.forget('boron') : p.adjust('boron', next, true)));
  };
  /** 打った数を決める。すぐに決めるか、少し待って決める */
  const settle = (isNow: boolean): void => {
    setTyped(null);
    act((p) => {
      if (isTyping && reading !== null) p.adjust('boron', reading, false);
      if (isNow) p.release('boron');
    });
  };
  const press = ({ key, nativeEvent }: KeyboardEvent): void => {
    if (nativeEvent.isComposing) return; // 日本語の変換を決める Enter と、変換をやめる Esc
    if (key === 'Enter' && !isWrong) settle(true);
    if (key !== 'Escape') return;
    setTyped(null);
    act((p) => p.forget('boron'));
  };
  const add = (change: number): void => {
    setTyped(null);
    act((p) => p.adjust('boron', Math.min(Math.max(value + change, BORON_GOALS.min), BORON_GOALS.max), false));
  };
  const button = (change: number, name: string) => (
    <button type="button" aria-label={name} title={reason} aria-disabled={disabled || undefined} onClick={disabled ? undefined : () => add(change)} className={BUTTON}>
      {change > 0 ? `+${STEP}` : `−${STEP}`}
    </button>
  );
  return (
    <div role="group" aria-label={t.boron} title={reason} className="relative flex max-w-full flex-wrap items-center gap-1.5 text-[0.8125rem] whitespace-nowrap text-muted">
      <span>
        {t.boron} <span className="inline-block min-w-13 text-right font-mono font-semibold text-ink tabular-nums">{fixed(shown.state.slow.boron, 1)}</span> →
      </span>
      {button(-STEP, t.boronLess(fixed(STEP, 0)))}
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={LONGEST}
        value={isTyping ? typed.written : writeBoron(value)}
        disabled={disabled}
        aria-label={t.boronGoal}
        aria-invalid={isWrong}
        aria-describedby={isWrong ? `${id}-range` : undefined}
        onChange={({ target }) => write(target.value)}
        onKeyDown={press}
        onBlur={() => (isTyping ? settle(false) : undefined)}
        className={`w-14 rounded border bg-raised px-1 text-right font-mono leading-5.5 text-ink tabular-nums disabled:cursor-not-allowed disabled:opacity-50 ${isWrong ? 'border-error' : 'border-line'}`}
      />
      {button(STEP, t.boronMore(fixed(STEP, 0)))}
      <span>ppm</span>
      {isWrong ? (
        // 高さを約束する窓では、並びを動かさないように、欄の下に重ねる。下になったボタンも押せる。狭い窓では、「スクラム」を隠さないように、1 行使って出す
        <span
          id={`${id}-range`}
          className="pointer-events-none w-full rounded border border-line bg-panel px-1.5 leading-5.5 font-semibold whitespace-normal text-changed md:absolute md:top-full md:right-0 md:z-10 md:mt-0.5 md:w-auto md:max-w-full"
        >
          {t.boronWrong(...range)}
        </span>
      ) : null}
    </div>
  );
}
