import { DEFAULT_HISTORY_LIMIT, inspect, type Plant, type PlantOf, type ReactorType, readRodControl, type Readings, type ReadingsOf, type RodControlReadings, type State, type StateOf } from '../../engine';
import { differing, type SettingKey, type Settings, settingsOf } from '../../share/experiment';
import { COEFFICIENT_UNITS, endText, settingText, type Text, writeNumber } from '../../text';
import { clock, fixed, gapText, inCelsius, multiple, type Placed, signed, smallPercent, subtract } from '../../text/format';
import { COMPARISONS, type ExperimentHandle } from '../hooks/use-experiment';
import type { PlayerHandle } from '../hooks/use-player';
import type { Operation, Rebuild, Side } from '../model/compare';
import { Button, Segments } from './Button';
import { Said } from './Said';

/** 並べる値 1 つ。`T` は炉型 */
interface Column<T extends ReactorType = ReactorType> {
  readonly unit: string;
  readonly digits: number;
  readonly of: (readings: ReadingsOf<T>, plant: PlantOf<T>, state: StateOf<T>) => number;
  /** キセノンとホウ素を計算する原子炉だけの値か */
  readonly isSlow?: boolean;
  /** 制御棒の自動の調整を計算する原子炉だけの値か */
  readonly isAuto?: boolean;
  /** 正の数に + を付けるか。反応度には、いつも付ける */
  readonly isSigned?: boolean;
  /** 小さい値の書き方（8.8）。`n` は、数字の桁。無ければ、小数 `digits` 桁 */
  readonly write?: (value: number, n?: number) => Placed;
}
// 並べる値（5.11・7.8・9.8）。単位と桁は、計測の欄と解説にそろえる
const POWER: Column = { unit: '%', digits: 1, of: ({ power }, { rated }) => (power / rated.power) * 100 };
/** 起動では、熱出力も、小さい値の書き方にする */
const SMALL_POWER: Column = { ...POWER, write: smallPercent };
const powerFor = ({ startup }: Plant): Column => (startup === null ? POWER : SMALL_POWER);
const ELECTRIC: Column = { unit: 'MWe', digits: 0, of: ({ electric }) => electric / 1e6 };
const RODS: Column = { unit: 'pcm', digits: 1, of: ({ reactivity }) => reactivity.rods * 1e5 };
const DOPPLER: Column = { unit: 'pcm', digits: 1, of: ({ reactivity }) => reactivity.doppler * 1e5 };
const FUEL: Column = { unit: '℃', digits: 1, of: ({ fuel }) => inCelsius(fuel) };
const FLOW: Column = { unit: '%', digits: 1, of: ({ flow }) => flow * 100 };
const pressureOf = (digits: number): Column => ({ unit: 'MPa', digits, of: ({ pressure }) => pressure / 1e6 });
const pcm = (key: 'moderator' | 'xenon' | 'boron'): Column<'pwr'> => ({ unit: 'pcm', digits: 1, of: ({ reactivity }) => reactivity[key] * 1e5 });
/** 自動の調整の、いまの値から読む */
const controlled = (read: (control: RodControlReadings) => number): Pick<Column<'pwr'>, 'of' | 'isAuto'> => ({ isAuto: true, of: (_, plant, state) => read(readRodControl(plant, state) as RodControlReadings) });
const PWR: Readonly<Record<Exclude<keyof Text['compare']['quantities'], 'times'>, Column<'pwr'>>> = {
  power: POWER,
  electric: ELECTRIC,
  rods: RODS,
  doppler: DOPPLER,
  moderator: pcm('moderator'),
  xenon: { ...pcm('xenon'), isSlow: true },
  boron: { ...pcm('boron'), isSlow: true },
  rodsOut: { unit: 'pcm', digits: 1, of: ({ rodsOut }) => rodsOut * 1e5, isSlow: true },
  fuel: FUEL,
  water: { unit: '℃', digits: 1, of: ({ water }) => inCelsius(water) },
  goal: { unit: '℃', digits: 1, ...controlled(({ goal }) => inCelsius(goal)) },
  error: { unit: '℃', digits: 1, isSigned: true, ...controlled(({ error }) => error) },
  pressure: pressureOf(2),
  margin: { unit: '℃', digits: 1, of: ({ boilingMargin }) => boilingMargin },
  flow: FLOW,
};
type Named<T extends ReactorType> = readonly [name: string, column: Column<T>];
function pwrColumns(plant: Plant, { compare: { quantities, timesUnit }, startup: { large } }: Text): readonly Named<'pwr'>[] {
  const keys = (Object.keys(PWR) as (keyof typeof PWR)[]).filter((key) => (plant.slow !== null || !PWR[key].isSlow) && (plant.rodControl !== null || !PWR[key].isAuto));
  if (plant.startup === null) return keys.map((key) => [quantities[key], PWR[key]]);
  // 起動で見るのは、熱出力と中性子の倍率。並べて先頭に置く
  const times: Column<'pwr'> = { unit: timesUnit, digits: 0, of: ({ neutron }, { start }) => neutron / start.power, write: (value, n) => multiple(value, large, n) };
  return [[quantities.power, SMALL_POWER], [quantities.times, times], ...keys.filter((key) => key !== 'power').map((key): Named<'pwr'> => [quantities[key], PWR[key]])];
}
const bwrColumns = ({ compare: { quantities: t }, bwr: { compare: b } }: Text): readonly Named<'bwr'>[] => [
  [t.power, POWER],
  [t.electric, ELECTRIC],
  [t.rods, RODS],
  [t.doppler, DOPPLER],
  [b.voidReactivity, { unit: 'pcm', digits: 1, of: ({ reactivity }) => reactivity.void * 1e5 }],
  [t.fuel, FUEL],
  [b.pressure, pressureOf(3)],
  [b.void, { unit: '%', digits: 1, of: (now) => now.void * 100 }],
  [b.flow, FLOW],
  [b.valve, { unit: '%', digits: 1, of: ({ valve }) => valve * 100 }],
];

/** 名前、前、後、差。差が数でなければ、空ける */
type Row = readonly [name: string, before: string, after: string, change: string];
interface Moment {
  readonly plant: Plant;
  readonly state: State;
}
const timeOf = ({ ticksPerSecond }: Plant, tick: number, { time }: Text): string => clock(tick / ticksPerSecond, time);

/** 2 つの数。反応度は、釣り合いからの変化なので、符号を付ける */
function rowOf(name: string, { unit, digits, isSigned = unit === 'pcm', write: writeSmall }: Pick<Column, 'unit' | 'digits' | 'isSigned' | 'write'>, from: number, to: number, { compare: t }: Text, note?: string): Row {
  const named = t.named(name, note === undefined ? unit : `${unit}${t.joint}${note}`);
  if (writeSmall !== undefined) {
    const [before, after] = [writeSmall(from), writeSmall(to)];
    return [named, before.text, after.text, gapText(before, after, writeSmall)];
  }
  const write = isSigned ? signed : fixed;
  return [named, write(from, digits), write(to, digits), subtract(from, to, digits)];
}
/** 2 つの瞬間の値。どちらも、同じ炉型の原子炉 */
function readingRows(before: Moment, after: Moment, text: Text): readonly Row[] {
  const [from, to] = [before, after].map(({ plant, state }) => inspect(plant, state)) as [Readings, Readings];
  const columns = (after.plant.type === 'bwr' ? bwrColumns(text) : pwrColumns(after.plant, text)) as readonly Named<ReactorType>[];
  return columns.map(([name, column]) => rowOf(name, column, column.of(from, before.plant, before.state as StateOf<ReactorType>), column.of(to, after.plant, after.state as StateOf<ReactorType>), text));
}

/** 組み替えた値 1 つ */
function settingRow(key: SettingKey, from: Settings, to: Settings, text: Text): Row {
  const name = text.settings.names[key];
  if (key === 'decay' || key === 'auto' || key === 'rodAuto') return [name, settingText(key, from, text), settingText(key, to, text), ''];
  return [text.compare.named(name, COEFFICIENT_UNITS[key]), writeNumber(from[key] as number), writeNumber(to[key] as number), ''];
}

interface TableProps {
  readonly label: string;
  /** 前と後の、列の名前と時刻 */
  readonly columns: readonly (readonly [name: string, time: string])[];
  readonly rows: readonly Row[];
  readonly text: Text;
}
function Table({ label, columns, rows, text }: TableProps) {
  const { compare: t } = text;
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
            {[before, after, change].map((written, i) => (
              <td key={i}>
                <Said text={text}>{written}</Said>
              </td>
            ))}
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
  const [from, to] = [before, after].map(({ plant }) => settingsOf(plant)) as [Settings, Settings];
  const changed = differing(from, to).map((key) => settingRow(key, from, to, text));
  const [power, ...rest] = readingRows(before, after, text) as [Row, ...Row[]];
  const rows: readonly Row[] = [
    ...(changed.length > 0 ? changed : [both(t.unchanged.name, () => t.unchanged.value)]),
    power,
    rowOf(t.highest, powerFor(after.plant), (before.highest / before.plant.rated.power) * 100, (after.highest / after.plant.rated.power) * 100, text, since === 0 ? undefined : t.since(timeOf(after.plant, since, text))),
    both(t.scram.name, ({ plant, state: { scram } }) => (scram === null ? t.scram.none : t.scram.at(timeOf(plant, scram.tick, text), events.scrams[scram.reason]))),
    both(t.end.name, ({ plant, state }) => {
      const { end } = inspect(plant, state);
      return end === null ? t.end.none : endText(plant.type, end, text);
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
