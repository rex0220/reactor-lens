import { useState } from 'react';
import { SECTION_LENGTHS } from '../../engine';
import type { Text } from '../../text';
import { clock, fixed, percent, shortClock } from '../../text/format';
import type { PlayerHandle } from '../hooks/use-player';
import { landmarksOf } from '../model/landmarks';
import { isBwr, type Player, SPEEDS } from '../model/player';
import { BoronField } from './BoronField';
import { Actions, Button, Segments } from './Button';
import { KnobSlider } from './KnobSlider';

/** 文字を大きくして入らなければ、中で折り返す */
const LABEL = 'flex max-w-full flex-wrap items-center gap-1.5 text-[0.8125rem] whitespace-nowrap text-muted';
const CHECK = 'size-4 accent-accent disabled:cursor-not-allowed disabled:opacity-50';

interface KnobsProps {
  readonly act: PlayerHandle['act'];
  readonly text: Text;
  /** 長い計算の間で、押せないか */
  readonly isLocked: boolean;
  /** 押せないわけか、操作の説明。長い計算の途中なら、それを先に書く */
  readonly noteFor: (own?: string) => string | undefined;
}

/** 入り切り。`name` は、見える字だけでは分からないときの、読み上げの名前 */
function Switch({ label, name, note, isOn, disabled, onSwitch }: { readonly label: string; readonly name?: string | undefined; readonly note: string | undefined; readonly isOn: boolean; readonly disabled: boolean; readonly onSwitch: (isOn: boolean) => void }) {
  return (
    <label className={LABEL} title={note}>
      <input type="checkbox" checked={isOn} disabled={disabled} aria-label={name} aria-description={note} onChange={({ target }) => onSwitch(target.checked)} className={CHECK} />
      {label}
    </label>
  );
}

/** 決めた負荷に着くまでの間の、いまの負荷（P108）。着いた後も、幅を空けておく。読み上げは、値の欄にある */
function LoadNow({ player: { plant, record, shown }, text: { controls: t } }: { readonly player: Player<'pwr'>; readonly text: Text }) {
  if (plant.rodControl === null) return null;
  const { load } = shown.state;
  return (
    <span aria-hidden="true" data-part="load-now" className="min-w-18 tabular-nums">
      {load === record.state.controls.load ? null : t.loadNow(percent(load, 1))}
    </span>
  );
}

/** 加圧水型の操作（STP-07・STP-19）。自動の調整が入っている間は、制御棒を手で動かせない */
function PwrKnobs({ player, act, text, isLocked, noteFor }: KnobsProps & { readonly player: Player<'pwr'> }) {
  const t = text.controls;
  const { record, planned } = player;
  const isScrammed = record.state.scram !== null;
  const scrammed = isScrammed ? t.scrammed : undefined;
  const isAuto = planned.rodAuto === true;
  const knob = { player, act, disabled: isLocked, reason: noteFor() };
  const rod = <KnobSlider {...knob} name="rod" label={t.rod} step={0.5} disabled={isLocked || isScrammed || isAuto} reason={noteFor(scrammed ?? (isAuto ? t.rodDriven : undefined))} />;
  const [label, name] = t.rodSwitch as [string, string];
  return (
    <>
      {planned.rodAuto === undefined ? (
        rod
      ) : (
        <div className={LABEL}>
          <Switch label={label} name={name} note={noteFor(scrammed ?? t.rodSwitchNote)} isOn={isAuto} disabled={isLocked || isScrammed} onSwitch={(isOn) => act((p) => p.automate(isOn))} />
          {rod}
        </div>
      )}
      <KnobSlider {...knob} name="load" label={t.load} step={1}>
        <LoadNow player={player} text={text} />
      </KnobSlider>
      <div className={LABEL}>
        <Switch label={t.pump} note={noteFor()} isOn={planned.pump === true} disabled={isLocked} onSwitch={(pump) => act((p) => p.control({ pump }))} />
        <KnobSlider {...knob} name="pumpSpeed" ariaLabel={t.pumpSpeed} step={1} />
      </div>
      <BoronField player={player} act={act} disabled={isLocked} reason={noteFor()} text={text} />
    </>
  );
}

/** 沸騰水型の操作（STP-15、7.8）。圧力の調整が入っている間は、弁を手で動かせない */
function BwrKnobs({ player, act, text, isLocked, noteFor }: KnobsProps & { readonly player: Player<'bwr'> }) {
  const { controls: t, bwr } = text;
  const { names, short, regulator, regulatorNote, regulated, scrammedValve } = bwr.controls;
  const { record, planned } = player;
  const isScrammed = record.state.scram !== null;
  const isRegulated = planned.regulator === true;
  const scrammed = isScrammed ? t.scrammed : undefined;
  const knob = { player, act, disabled: isLocked, reason: noteFor() };
  return (
    <>
      <KnobSlider {...knob} name="rod" label={names.rod} step={0.5} disabled={isLocked || isScrammed} reason={noteFor(scrammed)} />
      <KnobSlider {...knob} name="flow" label={short.flow} ariaLabel={names.flow} step={1} />
      <div className={LABEL}>
        <Switch label={regulator} note={noteFor(scrammed ?? regulatorNote)} isOn={isRegulated} disabled={isLocked || isScrammed} onSwitch={(isOn) => act((p) => p.regulate(isOn))} />
        <KnobSlider {...knob} name="valve" label={short.valve} ariaLabel={names.valve} step={1} disabled={isLocked || isRegulated} reason={noteFor(isScrammed ? scrammedValve : isRegulated ? regulated : undefined)} />
      </div>
    </>
  );
}

/** 操作（UI-02・STP-07）。時間の操作を先に、原子炉の操作を後に並べる。狭い窓では、主な 4 つのほかを畳む（5.6）。 */
export function ControlPanel({ player, act, text }: Pick<PlayerHandle, 'player' | 'act'> & { readonly text: Text }) {
  const [isOpen, setIsOpen] = useState(false);
  const t = text.controls;
  const { record, oldest, latest, plant, planned } = player;
  const { scram } = record.state;
  // キセノンとホウ素を計算する実験では、できごとと、目盛りの間隔が違う（P31）。起動では、臨界に届いたときも止まる（STP-18）。自動の調整では、制御棒が端に着いたときも止まる（STP-20）
  const notes = plant.startup !== null ? text.startup.notes : plant.rodControl !== null ? t.autoNotes[plant.slow === null ? 'fast' : 'slow'] : plant.slow === null ? { nextEvent: t.nextEventNote, stopsAtEvents: t.stopsAtEventsNote } : t.slowNotes;
  /** 長い計算の間は、「止める」と Reset のほかを押せない（5.5） */
  const isLocked = player.working !== null;
  /** 押せないわけ。長い計算の途中なら、それを先に書く */
  const noteFor = (own?: string): string | undefined => (isLocked ? t.locked : own);
  const isRunning = player.motion === 'run';
  const secondsAt = (position: number): number => player.recordAt(position).state.tick / plant.ticksPerSecond;
  const position = `${fixed(planned.position, 0)} / ${fixed(latest, 0)}`;
  const historyText = t.historyText(clock(secondsAt(planned.position), text.time), fixed(planned.position, 0), fixed(latest, 0));
  const hasOne = oldest === latest;
  const historyNote = noteFor(hasOne ? t.single : undefined);
  const knobs = { act, text, isLocked, noteFor };
  const scramNote = isBwr(player) ? text.bwr.controls.scramNote : t.scramNote;
  const landmarks = landmarksOf(plant).map((key) => {
    const at = player.before(key);
    const [label, name] = t.landmarks[key] as [string, string];
    return { key, label, name, at, disabled: isLocked || at === null, note: noteFor(at === null ? t.beforeNone : t.beforeNote(clock(secondsAt(at), text.time))) };
  });

  return (
    <section aria-label={t.title} className="controls flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-md border border-line bg-panel px-2.5 py-1.5">
      <div className="flex flex-wrap gap-1.5">
        <Button tone="run" className="min-w-22" onClick={() => act((p) => (isLocked || isRunning ? p.pause() : p.run()))}>
          {isLocked ? t.end : isRunning ? t.pause : t.run}
        </Button>
        <Button disabled={isLocked || record.position === oldest} note={noteFor(record.position === oldest ? t.atOldest : undefined)} onClick={() => act((p) => p.stepBack())}>
          {t.stepBack}
        </Button>
        <Button disabled={isLocked} note={noteFor()} onClick={() => act((p) => p.step())}>
          {t.step}
        </Button>
        <Button disabled={isLocked} note={noteFor(notes.nextEvent)} onClick={() => act((p) => p.nextEvent())}>
          {t.nextEvent}
        </Button>
        <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)} className="rounded border border-line px-2 py-1 text-sm font-semibold hover:bg-raised md:hidden">
          {t.more}
        </button>
      </div>
      <div className={isOpen ? 'contents' : 'contents max-md:hidden'}>
        <Button note={t.resetNote} onClick={() => act((p) => p.reset())}>
          {t.reset}
        </Button>
        <label className={LABEL} title={notes.stopsAtEvents}>
          <input type="checkbox" checked={player.stopsAtEvents} onChange={({ target }) => act((p) => p.setStopsAtEvents(target.checked))} className={CHECK} />
          {t.stopsAtEvents}
        </label>
        <div className={LABEL} title={t.lengthNote}>
          <span aria-hidden="true">{t.length}</span>
          <Segments label={t.length} current={player.length} choices={SECTION_LENGTHS.map((key) => ({ key, label: t.lengths[key] }))} onChoose={(length) => act((p) => p.setLength(length))} />
        </div>
        <div className={LABEL}>
          <span aria-hidden="true">{t.speed}</span>
          <Segments label={t.speed} current={player.speed} choices={SPEEDS.map((key) => ({ key, label: t.speeds[key], note: t.speedNote(fixed(key, 0)) }))} onChoose={(speed) => act((p) => p.setSpeed(speed))} />
        </div>
        <div className={LABEL}>
          <span aria-hidden="true">{t.before}</span>
          <Actions label={t.before} actions={landmarks} onPress={(key) => act((p) => p.seekBefore(key))} />
        </div>
        <label className={`${LABEL} flex-auto`} title={historyNote}>
          {t.history} {t.oldest(shortClock(secondsAt(oldest)))}
          <input
            type="range"
            min={oldest}
            max={latest}
            value={planned.position}
            disabled={isLocked || hasOne}
            aria-valuetext={historyText}
            aria-description={historyNote}
            onChange={({ target }) => act((p) => p.seek(Number(target.value)))}
            className="w-15 flex-1 accent-accent disabled:cursor-not-allowed disabled:opacity-50"
          />
          {/* 読み上げは、つまみの aria-valuetext に任せる。動いている間に、読み上げを続けない */}
          <span aria-hidden="true" className="min-w-10.5 text-right font-mono font-semibold text-ink tabular-nums">
            {position}
          </span>
        </label>
        {isBwr(player) ? <BwrKnobs {...knobs} player={player} /> : <PwrKnobs {...knobs} player={player as Player<'pwr'>} />}
        <Switch label={t.autoScram} note={noteFor()} isOn={planned.autoScram} disabled={isLocked} onSwitch={(autoScram) => act((p) => p.control({ autoScram }))} />
        <Button tone="danger" disabled={isLocked || scram !== null} note={noteFor(scram === null ? scramNote : t.scrammed)} onClick={() => act((p) => p.control({ scram: true }))}>
          {t.scram}
        </Button>
      </div>
    </section>
  );
}
