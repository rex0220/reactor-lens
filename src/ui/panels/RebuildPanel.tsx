import { type FormEvent, useId } from 'react';
import { BUILD_KEYS, type BuildSettings, NUMBER_KEYS, type NumberKey, settingsOf } from '../../share/experiment';
import { COEFFICIENT_UNIT, longestOf, rangeOf, readNumber, type Text, writeNumber } from '../../text';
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
      <span className="text-muted">{COEFFICIENT_UNIT}</span>
      <span id={`${id}-range`} className={isWrong ? 'font-semibold text-changed' : 'text-faint'}>
        {isWrong ? t.wrong(...range) : t.range(...range)}
      </span>
    </div>
  );
}

type RebuildPanelProps = Pick<PlayerHandle, 'player'> & Pick<ExperimentHandle, 'drafts' | 'write' | 'rebuild'> & { readonly text: Text };

/** 組み替え（UI-10、5.11）。押すまでは、何も変わらない。 */
export function RebuildPanel({ player, drafts, write, rebuild, text }: RebuildPanelProps) {
  const t = text.rebuild;
  const now = settingsOf(player.plant.definition);
  const writtenOf = (key: NumberKey): string => drafts[key] ?? writeNumber(now[key]);
  const decay = drafts.decay ?? now.decay;
  /** 書いてある値。読めない数は null */
  const values = { doppler: readNumber('doppler', writtenOf('doppler')), moderator: readNumber('moderator', writtenOf('moderator')), decay };
  const changed = BUILD_KEYS.filter((key) => values[key] !== now[key]);
  /** 押せないわけ。押せるなら無い */
  const reasonFor = (): string | undefined => {
    if (player.working !== null) return text.controls.locked;
    if (changed.length === 0) return t.same;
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
        <p className="min-w-0 flex-[1_1_14rem] text-muted">{t.note}</p>
      </div>
      <div className="fields">
        {NUMBER_KEYS.map((key) => (
          <NumberField key={key} name={key} value={writtenOf(key)} longest={longestOf(now[key])} onWrite={(written) => write({ [key]: written })} text={text} />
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
