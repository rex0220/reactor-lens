import { DEFAULT_HISTORY_LIMIT, inspect, type Plant, type Readings, type State } from '../../engine/pwr-only';
import { differing, type SettingKey, type Settings, settingsOf } from '../../share/experiment';
import { COEFFICIENT_UNIT, settingText, type Text, writeNumber } from '../../text';
import { clock, fixed, inCelsius, signed, subtract } from '../../text/format';
import { COMPARISONS, type ExperimentHandle } from '../hooks/use-experiment';
import type { PlayerHandle } from '../hooks/use-player';
import type { Operation, Rebuild, Side } from '../model/compare';
import { Button, Segments } from './Button';

type Quantity = keyof Text['compare']['quantities'];
interface Column {
  readonly unit: string;
  readonly digits: number;
  readonly of: (readings: Readings, plant: Plant) => number;
  /** キセノンとホウ素を計算する原子炉だけの値か */
  readonly isSlow?: boolean;
}
const pcm = (key: 'rods' | 'doppler' | 'moderator' | 'xenon' | 'boron'): Column => ({ unit: 'pcm', digits: 1, of: ({ reactivity }) => reactivity[key] * 1e5 });
const POWER: Column = { unit: '%', digits: 1, of: ({ power }, { rated }) => (power / rated.power) * 100 };
/** 並べる値（5.11）。単位と桁は、計測の欄と解説にそろえる */
const QUANTITIES: Readonly<Record<Quantity, Column>> = {
  power: POWER,
  electric: { unit: 'MWe', digits: 0, of: ({ electric }) => electric / 1e6 },
  rods: pcm('rods'),
  doppler: pcm('doppler'),
  moderator: pcm('moderator'),
  xenon: { ...pcm('xenon'), isSlow: true },
  boron: { ...pcm('boron'), isSlow: true },
  rodsOut: { unit: 'pcm', digits: 1, of: ({ rodsOut }) => rodsOut * 1e5, isSlow: true },
  fuel: { unit: '℃', digits: 1, of: ({ fuel }) => inCelsius(fuel) },
  water: { unit: '℃', digits: 1, of: ({ water }) => inCelsius(water) },
  pressure: { unit: 'MPa', digits: 2, of: ({ pressure }) => pressure / 1e6 },
  margin: { unit: '℃', digits: 1, of: ({ boilingMargin }) => boilingMargin },
  flow: { unit: '%', digits: 1, of: ({ flow }) => flow * 100 },
};

/** 名前、前、後、差。差が数でなければ、空ける */
type Row = readonly [name: string, before: string, after: string, change: string];
interface Moment {
  readonly plant: Plant;
  readonly state: State;
}
const timeOf = ({ ticksPerSecond }: Plant, tick: number, { time }: Text): string => clock(tick / ticksPerSecond, time);

/** 2 つの数。反応度は、釣り合いからの変化なので、符号を付ける */
function rowOf(name: string, { unit, digits }: Column, from: number, to: number, { compare: t }: Text, note?: string): Row {
  const write = unit === 'pcm' ? signed : fixed;
  return [t.named(name, note === undefined ? unit : `${unit}${t.joint}${note}`), write(from, digits), write(to, digits), subtract(from, to, digits)];
}
/** 2 つの瞬間の値 */
function readingRows(before: Moment, after: Moment, text: Text): readonly Row[] {
  const [from, to] = [before, after].map(({ plant, state }) => inspect(plant, state)) as [Readings, Readings];
  const keys = (Object.keys(QUANTITIES) as Quantity[]).filter((key) => after.plant.slow !== null || !QUANTITIES[key].isSlow);
  return keys.map((key) => {
    const quantity = QUANTITIES[key];
    return rowOf(text.compare.quantities[key], quantity, quantity.of(from, before.plant), quantity.of(to, after.plant), text);
  });
}

/** 組み替えた値 1 つ */
function settingRow(key: SettingKey, from: Settings, to: Settings, text: Text): Row {
  const name = text.settings.names[key];
  if (key === 'decay' || key === 'auto') return [name, settingText(key, from, text), settingText(key, to, text), ''];
  return [text.compare.named(name, COEFFICIENT_UNIT), writeNumber(from[key]), writeNumber(to[key]), ''];
}

interface TableProps {
  readonly label: string;
  /** 前と後の、列の名前と時刻 */
  readonly columns: readonly (readonly [name: string, time: string])[];
  readonly rows: readonly Row[];
  readonly text: Text;
}
function Table({ label, columns, rows, text: { compare: t } }: TableProps) {
  return (
    <table className="compare w-full" aria-label={label}>
      <thead>
        <tr>
          <th scope="col">{t.columns.item}</th>
          {columns.map(([name, time]) => (
            <th key={name} scope="col">
              <b className="font-semibold text-ink">{name}</b> <span className="inline-block">{time}</span>
            </th>
          ))}
          <th scope="col">{t.columns.change}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, before, after, change]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>{before}</td>
            <td>{after}</td>
            <td>{change}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** 操作の前と、いま */
function OperationTable({ operation: { before, after }, plant, text }: { readonly operation: Operation; readonly plant: Plant; readonly text: Text }) {
  const t = text.compare;
  if (before === null) return <p className="text-muted">{t.noBefore}</p>;
  const [from, to] = [before.record, after].map(({ state }) => ({ plant, state })) as [Moment, Moment];
  return (
    <>
      <p className="text-muted">{t.kinds[before.kind]}</p>
      <Table label={t.names.operation} columns={[[t.columns.before, timeOf(plant, from.state.tick, text)], [t.columns.now, timeOf(plant, to.state.tick, text)]]} rows={readingRows(from, to, text)} text={text} />
    </>
  );
}

/** 組み替えの前と後 */
function RebuildTable({ rebuild, text }: { readonly rebuild: Rebuild | null; readonly text: Text }) {
  const { compare: t, events } = text;
  if (rebuild === null) return <p className="text-muted">{t.noEarlier}</p>;
  if (rebuild.kind === 'pending') return <p className="text-muted">{t.pending}</p>;
  if (rebuild.kind === 'lost') {
    const since = timeOf(rebuild.plant, rebuild.since, text);
    return <p className="text-changed">{rebuild.isOpened ? t.beforeOpened(since) : t.lost(since, fixed(DEFAULT_HISTORY_LIMIT, 0))}</p>;
  }
  const { tick, since, isShort, before, after } = rebuild;
  const sides = [before, after] as const;
  const time = timeOf(after.plant, tick, text);
  /** 前と後を、同じ書き方で書く */
  const both = (name: string, write: (side: Side) => string): Row => [name, write(before), write(after), ''];
  const [from, to] = [before, after].map(({ plant }) => settingsOf(plant.definition)) as [Settings, Settings];
  const changed = differing(from, to).map((key) => settingRow(key, from, to, text));
  const [power, ...rest] = readingRows(before, after, text) as [Row, ...Row[]];
  const rows: readonly Row[] = [
    ...(changed.length > 0 ? changed : [both(t.unchanged.name, () => t.unchanged.value)]),
    power,
    rowOf(t.highest, POWER, (before.highest / before.plant.rated.power) * 100, (after.highest / after.plant.rated.power) * 100, text, since === 0 ? undefined : t.since(timeOf(after.plant, since, text))),
    both(t.scram.name, ({ plant, state: { scram } }) => (scram === null ? t.scram.none : t.scram.at(timeOf(plant, scram.tick, text), events.scrams[scram.reason]))),
    both(t.end.name, ({ plant, state }) => {
      const { end } = inspect(plant, state);
      return end === null ? t.end.none : events.ends[end];
    }),
    ...rest,
  ];
  return (
    <>
      {isShort ? <p className="text-muted">{t.short(time)}</p> : null}
      {before.openedAt === null ? null : <p className="text-changed">{t.opened(timeOf(before.plant, before.openedAt, text))}</p>}
      {sides.some(({ isOperated }) => isOperated) ? <p className="text-changed">{t.operated}</p> : null}
      <Table label={t.names.rebuild} columns={[[t.columns.before, time], [t.columns.after, time]]} rows={rows} text={text} />
    </>
  );
}

type ComparePanelProps = Pick<PlayerHandle, 'player' | 'comparer' | 'act'> & Pick<ExperimentHandle, 'comparison' | 'compare'> & { readonly text: Text };

/** 前と後（UI-11、5.11）。2 通りの比べ方を、欄の中で切り替える。 */
export function ComparePanel({ player, comparer, act, comparison, compare, text }: ComparePanelProps) {
  const t = text.compare;
  return (
    <>
      <div className="mb-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
        <Segments label={t.title} current={comparison} choices={COMPARISONS.map((key) => ({ key, label: t.names[key] }))} onChoose={compare} />
        {comparison === 'operation' ? (
          <Button disabled={player.working !== null} note={player.working === null ? undefined : text.controls.locked} className="py-0! text-[0.8125rem]!" onClick={() => act((p) => p.pickBaseline())}>
            {t.pick}
          </Button>
        ) : null}
      </div>
      {comparison === 'operation' ? <OperationTable operation={comparer.operation} plant={player.plant} text={text} /> : <RebuildTable rebuild={comparer.rebuild} text={text} />}
    </>
  );
}
