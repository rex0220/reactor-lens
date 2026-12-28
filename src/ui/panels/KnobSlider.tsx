import { useEffect, useRef } from 'react';
import { CONTROL_RANGES } from '../../engine/pwr-only';
import { knobPercent } from '../../text/format';
import type { PlayerHandle } from '../hooks/use-player';
import type { KnobKey } from '../model/player';

interface KnobSliderProps extends Pick<PlayerHandle, 'player' | 'act'> {
  readonly name: KnobKey;
  /** 見える名前。省くと、読み上げの名前だけを付ける */
  readonly label?: string;
  readonly ariaLabel?: string;
  /** きざみ（%） */
  readonly step: number;
  readonly disabled: boolean;
  /** 動かせないわけ */
  readonly reason?: string | undefined;
}

/** 操作のつまみ（STP-07）。動かしている間は数字だけを変え、離したとき（キーなら少し待ってから）記録にする（5.5）。 */
export function KnobSlider({ player, act, name, label, ariaLabel, step, disabled, reason }: KnobSliderProps) {
  const isHeld = useRef(false);
  const { draft, record } = player;
  const value = draft?.key === name ? draft.value : record.state.controls[name];
  const written = knobPercent(value);
  const release = (): void => {
    if (!isHeld.current) return;
    isHeld.current = false;
    act((p) => p.release());
  };
  // つかんでいる間に動かせなくなると（スクラム）、離したことが届かない
  useEffect(() => {
    if (disabled) isHeld.current = false;
  }, [disabled]);
  return (
    <label title={reason} className="flex max-w-full flex-wrap items-center gap-1.5 text-[0.8125rem] whitespace-nowrap text-muted">
      {label}
      <input
        type="range"
        min={CONTROL_RANGES[name].min}
        max={CONTROL_RANGES[name].max}
        step={step}
        value={Math.round(value * 1e6) / 1e4}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-description={reason}
        aria-valuetext={written}
        onPointerDown={() => void (isHeld.current = true)}
        onPointerUp={release}
        onPointerCancel={release}
        onKeyDown={() => void (isHeld.current = false)}
        onChange={({ target }) => act((p) => p.adjust(name, Number(target.value) / 100, isHeld.current))}
        className="w-16 accent-accent disabled:cursor-not-allowed disabled:opacity-50"
      />
      {/* 桁が変わっても、隣がずれない幅 */}
      <span aria-hidden="true" className="min-w-10.5 font-mono font-semibold text-ink tabular-nums">
        {written}
      </span>
    </label>
  );
}
