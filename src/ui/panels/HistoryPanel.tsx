import { useState } from 'react';
import type { Controls } from '../../engine';
import { changeText, eventText, type Text } from '../../text';
import { clock, fixed } from '../../text/format';
import type { PlayerHandle } from '../hooks/use-player';
import type { Note } from '../model/landmarks';

/** 1 度に出す件数。自動スクラムを切ると、逃がし弁の開閉だけで何千件にもなりうる */
const PAGE = 200;

/** 履歴の欄（UI-08・5.10）。残っている記録のできごとと手の操作を、古い順に並べる。押すと、その記録へ移る。 */
export function HistoryPanel({ player, act, text }: Pick<PlayerHandle, 'player' | 'act'> & { readonly text: Text }) {
  const [limit, setLimit] = useState(PAGE);
  const t = text.history;
  const { plant, notes, record, latest, recordAt } = player;
  const timeOf = (tick: number): string => clock(tick / plant.ticksPerSecond, text.time);
  const older = Math.max(notes.length - limit, 0);

  const write = ({ position, what }: Note): string => {
    // 予定の操作は、区間の初めに入る。手の操作も、変える前の値は、1 つ前の記録にある
    const before = recordAt(position - 1).state.controls;
    return what.kind === 'control' ? t.control(changeText(what.change, text, before)) : eventText(what, text, { plant, before, state: recordAt(position).state });
  };
  /** まだ入っていない予定の操作。いちばん新しい記録から先のもの */
  const planned = (): readonly { readonly tick: number; readonly written: string }[] => {
    const { controls, applied, scram } = recordAt(latest).state;
    let before: Partial<Controls> = scram === null ? controls : { ...controls, rod: undefined };
    return plant.schedule.slice(applied).map(({ tick, change }) => {
      const skipped = scram === null ? [] : (['rod', 'scram'] as const).filter((name) => change[name] !== undefined).map((name) => text.controls[name]);
      const written = `${t.planned(changeText(change, text, before))}${skipped.length > 0 ? t.plannedSkips(skipped.join(text.events.joint)) : ''}`;
      const { scram: _, rod, ...others } = change;
      before = { ...before, ...others, ...(rod === undefined || scram !== null ? {} : { rod }) };
      return { tick, written };
    });
  };

  return (
    <>
      {notes.length === 0 ? <p className="text-muted">{t.none}</p> : <p className="text-muted">{t.note}</p>}
      {older === 0 ? null : (
        <button type="button" onClick={() => setLimit(limit + PAGE)} className="my-0.5 rounded border border-line px-1.5 font-semibold hover:bg-raised">
          {t.older(fixed(Math.min(older, PAGE), 0))}
        </button>
      )}
      <ol>
        {notes.slice(older).map((note, i) => (
          <li key={`${note.position} ${older + i}`}>
            <button
              type="button"
              aria-current={note.position === record.position || undefined}
              aria-disabled={player.working !== null || undefined}
              title={player.working === null ? undefined : text.controls.locked}
              onClick={player.working === null ? () => act((p) => p.seek(note.position)) : undefined}
              className={`w-full border-b border-raised text-left focus-visible:-outline-offset-2 ${note.position === record.position ? 'text-here' : ''} ${player.working === null ? 'hover:bg-raised' : 'cursor-not-allowed'}`}
            >
              <span className="mr-2 font-mono whitespace-nowrap text-muted tabular-nums">{timeOf(note.what.tick)}</span>
              {write(note)}
            </button>
          </li>
        ))}
        {planned().map(({ tick, written }) => (
          <li key={`planned ${tick}`} className="border-b border-raised text-muted">
            <span className="mr-2 font-mono whitespace-nowrap tabular-nums">{timeOf(tick)}</span>
            {written}
          </li>
        ))}
      </ol>
    </>
  );
}
