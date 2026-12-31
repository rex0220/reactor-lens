import { useRef } from 'react';
import { changesFrom, controlOf, type Difference, hasPositiveVoid, isCarried, standardControls, standardOf } from '../../share/experiment';
import { differenceText, type Text } from '../../text';
import type { ExperimentHandle } from '../hooks/use-experiment';
import type { PlayerHandle } from '../hooks/use-player';

type ChangesPanelProps = Pick<PlayerHandle, 'player' | 'act'> & Pick<ExperimentHandle, 'rebuild'> & { readonly text: Text };

/** 標準と違う値と、1 つずつ戻すボタン（UI-10、5.11）。違う値が無くても、場所を取っておく。 */
export function ChangesPanel({ player, act, rebuild, text }: ChangesPanelProps) {
  const row = useRef<HTMLElement>(null);
  const t = text.changes;
  const { controls, scram } = player.record.state;
  const { plant } = player;
  const changes = changesFrom(plant, controls);

  const restore = ({ kind, key }: Difference): void => {
    if (kind === 'control') act((p) => p.control({ [key]: controlOf(standardControls(plant), key) }));
    // 自動スクラムと自動の調整の始めの値は、いまの値を引き継ぐ。いまの値が標準のときだけ、ここに来る
    else rebuild(isCarried(key) ? {} : { [key]: standardOf(plant)[key] });
    row.current?.focus(); // 押したボタンは消えるので、行にフォーカスを残す
  };
  return (
    <section ref={row} tabIndex={-1} aria-label={t.title} className="changes scroll-pane flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[0.8125rem] leading-6 text-muted">
      <h2>
        {t.title}: {changes.length === 0 ? <span className="text-faint">{t.none}</span> : null}
      </h2>
      {changes.map((change) => {
        const { kind, key } = change;
        const { name, value, standard } = differenceText(change, text, plant, controls);
        const label = kind === 'control' ? t.restore : t.restart;
        const reason = player.working !== null ? text.controls.locked : kind === 'control' && (key === 'rod' || key === 'valve') && scram !== null ? text.controls.scrammed : undefined;
        const isOff = reason !== undefined;
        return (
          <span key={key} data-change={key}>
            {name} <b className="font-semibold text-changed">{value}</b>
            {t.standard(standard)}{' '}
            <button
              type="button"
              aria-disabled={isOff || undefined}
              aria-label={t.action(label, name)}
              title={reason}
              onClick={isOff ? undefined : () => restore(change)}
              className="rounded border border-line px-1.5 leading-5 font-semibold whitespace-nowrap text-ink not-aria-disabled:hover:bg-raised aria-disabled:cursor-not-allowed aria-disabled:text-faint"
            >
              {label}
            </button>
            {/* ボイド係数が正なら、値によらず、仮の原子炉だと断る（UI-23・P66） */}
            {key === 'void' && hasPositiveVoid(plant) ? <span className="text-changed"> {text.bwr.positive}</span> : null}
          </span>
        );
      })}
    </section>
  );
}
