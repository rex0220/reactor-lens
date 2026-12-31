import { type FormEvent, useId } from 'react';
import { type BuildKey, type BuildSettings, NUMBER_KEYS, type NumberKey, settingsOf } from '../../share/experiment';
import { COEFFICIENT_UNITS, longestOf, rangeOf, readNumber, type Text, writeNumber } from '../../text';
import type { ExperimentHandle } from '../hooks/use-experiment';
import type { PlayerHandle } from '../hooks/use-player';
import { Button } from './Button';

interface NumberFieldProps {
  readonly name: NumberKey;
  readonly value: string;
  /** 書いてよい文字の数 */
  readonly longest: number;
  readonly onWrite: (written: string) => void;
  readonly text: Text;
}

/** 数を書く欄。範囲をいつも添え、外れたら、そのわけに替える */
function NumberField({ name, value, longest, onWrite, text: { rebuild: t, settings } }: NumberFieldProps) {
  const id = useId();
  const isWrong = readNumber(name, value) === null;
  const range = rangeOf(name);
  return (
    <div className="flex flex-wrap items-center gap-x-1.5">
      <label htmlFor={id} className="text-muted">
        {settings.names[name]}
      </label>
      <input
        id={id}
        type="text"
        inputMode="text" // 数字だけの字盤には、負の符号が無いことがある
        autoComplete="off"
        maxLength={longest}
        value={value}
        aria-invalid={isWrong}
        aria-describedby={`${id}-range`}
        onChange={({ target }) => onWrite(target.value)}
        className={`w-20 rounded border bg-raised px-1 text-right font-mono leading-5 tabular-nums ${isWrong ? 'border-error' : 'border-line'}`}
      />
      <span className="text-muted">{COEFFICIENT_UNITS[name]}</span>
      <span id={`${id}-range`} className={isWrong ? 'font-semibold text-changed' : 'text-faint'}>
        {isWrong ? t.wrong(...range) : t.range(...range)}
      </span>
    </div>
  );
}

type RebuildPanelProps = Pick<PlayerHandle, 'player'> & Pick<ExperimentHandle, 'drafts' | 'write' | 'rebuild'> & { readonly text: Text };

/** 組み替え（UI-10・UI-21、5.11・9.8）。数で書く値は、炉型で違う。押すまでは、何も変わらない。 */
export function RebuildPanel({ player, drafts, write, rebuild, text }: RebuildPanelProps) {
  const t = text.rebuild;
  const { plant } = player;
  const numbers: readonly NumberKey[] = NUMBER_KEYS[plant.type];
  const now = settingsOf(plant);
  const numberNow = (key: NumberKey): number => now[key] as number;
  const writtenOf = (key: NumberKey): string => drafts[key] ?? writeNumber(numberNow(key));
  const decay = drafts.decay ?? now.decay;
  /** 書いてある値。読めない数は null */
  const values: Partial<Readonly<Record<BuildKey, number | boolean | null>>> = { ...Object.fromEntries(numbers.map((key) => [key, readNumber(key, writtenOf(key))])), decay };
  /** 自動の調整の入り切りが、始めの値と違うか。値を変えなくても、やり直せば、違う始まりになる（P114） */
  const isSwitched = player.planned.rodAuto !== now.rodAuto;
  const changed = ([...numbers, 'decay'] as const).filter((key) => values[key] !== now[key]);
  /** 押せないわけ。押せるなら無い */
  const reasonFor = (): string | undefined => {
    if (player.working !== null) return text.controls.locked;
    if (changed.length === 0 && !isSwitched) return plant.rodControl === null ? t.same : t.autoSame;
    return changed.some((key) => values[key] === null) ? t.outside : undefined;
  };
  const reason = reasonFor();

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (reason === undefined) rebuild(Object.fromEntries(changed.map((key) => [key, values[key]])) as Partial<BuildSettings>);
  };
  return (
    <form onSubmit={submit}>
      <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        <Button isSubmit disabled={reason !== undefined} note={reason} className="py-0.5">
          {t.apply}
        </Button>
        <p className="min-w-0 flex-[1_1_14rem] text-muted">{plant.rodControl === null ? t.note : t.autoNote}</p>
      </div>
      <div className="fields">
        {numbers.map((key) => (
          <NumberField key={key} name={key} value={writtenOf(key)} longest={longestOf(numberNow(key))} onWrite={(written) => write({ [key]: written })} text={text} />
        ))}
        <label className="flex items-center gap-1.5 text-muted">
          <input type="checkbox" checked={decay} onChange={({ target }) => write({ decay: target.checked })} className="size-4 accent-accent" />
          {t.decay}
        </label>
      </div>
      <p className="mt-1 text-muted">{t.lesson}</p>
    </form>
  );
}
