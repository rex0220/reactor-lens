import { type ReactNode, useEffect, useRef } from 'react';
import { BWR_CONTROL_RANGES, CONTROL_RANGES, loadRangeOf, type Plant, type Range } from '../../engine';
import { controlOf } from '../../share/experiment';
import { knobPercent, percent } from '../../text/format';
import type { PlayerHandle } from '../hooks/use-player';
import type { KnobKey } from '../model/player';

/** 制御棒の範囲は、どちらの炉型でも同じ */
const RANGES: Readonly<Record<KnobKey, Range>> = { ...CONTROL_RANGES, flow: BWR_CONTROL_RANGES.flow, valve: BWR_CONTROL_RANGES.valve };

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
  /** 値の後に添える字 */
  readonly children?: ReactNode;
}
/** 定格を 1 とする割合を、% にする。`1.1 * 100` のような端数は、出さない */
const inPercent = (share: number): number => Math.round(share * 1e6) / 1e4;
/** 動かせる範囲（%）。負荷は、原子炉で違う（STP-17・STP-19） */
function rangeOf(name: KnobKey, plant: Plant): Range {
  if (name !== 'load' || plant.type === 'bwr') return RANGES[name];
  const { min, max } = loadRangeOf(plant);
  return { min: inPercent(min), max: inPercent(max) };
}
/** `100.0%` や `68.32%` のように、6 文字になるつまみか。圧力の調整か自動の調整が動かした値は、切った後も、細かい */
const isWide = (name: KnobKey, { rodControl }: Plant): boolean => name === 'valve' || (name === 'rod' && rodControl !== null);

/**
 * 操作のつまみ（STP-07・STP-15・STP-19）。動かしている間は数字だけを変え、離したとき（キーなら少し待ってから）記録にする（5.5）。
 * 圧力の調整が動かしている弁と、自動の調整が動かしている制御棒は、決めた値が無いので、図と同じ瞬間の、いまの値を見せる（7.8・9.8）。
 */
export function KnobSlider({ player, act, name, label, ariaLabel, step, disabled, reason, children }: KnobSliderProps) {
  /** つまみをつかんでいる指（`pointerId`） */
  const held = useRef<number | null>(null);
  const { draft, record, shown, plant } = player;
  const { min, max } = rangeOf(name, plant);
  const chosen = draft?.key === name ? draft.value : (controlOf(record.state.controls, name) as number | null);
  const value = chosen ?? (shown.state.type === 'bwr' ? shown.state.valve : shown.state.rod);
  const written = chosen === null ? percent(value, 1) : knobPercent(value);
  // 離したことは、つまみの外でも受け取る。つかんでいる間にキーを押しても、離すまで待つ（3E-01）
  useEffect(() => {
    const release = ({ pointerId }: PointerEvent): void => {
      if (held.current !== pointerId) return;
      held.current = null;
      act((p) => p.release(name));
    };
    const types = ['pointerup', 'pointercancel'] as const;
    for (const type of types) window.addEventListener(type, release);
    return () => {
      for (const type of types) window.removeEventListener(type, release);
    };
  }, [act, name]);
  // つかんでいる間に動かせなくなると（スクラム）、離したことが届かない
  useEffect(() => {
    if (disabled) held.current = null;
  }, [disabled]);
  return (
    <label title={reason} className="flex max-w-full flex-wrap items-center gap-1.5 text-[0.8125rem] whitespace-nowrap text-muted">
      {label}
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={inPercent(value)}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-description={reason}
        aria-valuetext={written}
        onPointerDown={({ pointerId }) => void (held.current = pointerId)}
        onChange={({ target }) => act((p) => p.adjust(name, Number(target.value) / 100, held.current !== null))}
        className="w-16 accent-accent disabled:cursor-not-allowed disabled:opacity-50"
      />
      {/* 桁が変わっても、隣がずれない幅 */}
      <span aria-hidden="true" className={`${isWide(name, plant) ? 'min-w-12.5' : 'min-w-10.5'} font-mono font-semibold text-ink tabular-nums`}>
        {written}
      </span>
      {children}
    </label>
  );
}
