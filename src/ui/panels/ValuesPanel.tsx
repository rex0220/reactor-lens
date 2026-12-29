import { type Energy, type EnergyOf, inspect, type ReactorType, type ReadingsOf } from '../../engine';
import { controlOf } from '../../share/experiment';
import { type Tab, TABS } from '../../share/look';
import type { Text } from '../../text';
import { celsius, clock, concentration, cubicMetres, fixed, megajoules, megawatts, percent, pressure, reactivity, signed } from '../../text/format';
import type { ExperimentHandle } from '../hooks/use-experiment';
import type { PlayerHandle } from '../hooks/use-player';
import type { Player } from '../model/player';
import { Segments } from './Button';
import { ComparePanel } from './ComparePanel';
import { HistoryPanel } from './HistoryPanel';
import { Panel } from './Panel';
import { RebuildPanel } from './RebuildPanel';

type Row = readonly [name: string, value: string, note?: string];
function Rows({ rows }: { readonly rows: readonly Row[] }) {
  return (
    <dl className="readings">
      {rows.map(([name, value, note]) => (
        <div key={name} title={note} className="flex flex-wrap justify-between gap-x-2 border-b border-raised">
          <dt className="text-muted">{name}</dt>
          <dd className="ml-auto font-mono whitespace-nowrap tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

interface ValuesProps {
  readonly player: Player;
  readonly text: Text;
}

/** 収支の行。残差のほか */
type Heat = readonly [name: string, joules: number];
function heatsOf(type: ReactorType, energy: Energy, { values: t, bwr: { values: b } }: Text): readonly Heat[] {
  const { fission, decay, turbine } = energy;
  const shared: readonly Heat[] = [
    [t.fission, fission],
    [t.decay, decay],
    [t.usedByTurbine, -turbine],
  ];
  if (type === 'bwr') {
    const { bypass, relief, fuel, steam, water } = energy as EnergyOf<'bwr'>;
    return [...shared, [b.lostByBypass, -bypass], [b.lostByRelief, -relief], [t.storedInFuel, fuel], [b.storedInSteam, steam], [b.storedInWater, water]];
  }
  const { dump, fuel, water, steamSide } = energy as EnergyOf<'pwr'>;
  return [...shared, [t.lostByDump, -dump], [t.storedInFuel, fuel], [t.storedInWater, water], [t.storedInSteamSide, steamSide]];
}

/** 見せている区間の、熱の収支（J）。途中を見せている間も、区間の終わりまでの収支を出す */
function Balance({ player: { plant, shown, oldest, recordAt }, text }: ValuesProps) {
  const t = text.values;
  const { energy, cause, state } = recordAt(Math.max(shown.position, oldest));
  if (energy === null) return <p className="text-muted">{cause.kind === 'section' ? t.droppedBalance : cause.kind === 'opened' ? t.openedBalance : t.noBalance}</p>;
  const timeOf = (tick: number): string => clock(tick / plant.ticksPerSecond, text.time);
  const heats = heatsOf(plant.type, energy, text);
  const largest = Math.max(...heats.map(([, joules]) => Math.abs(joules)));
  return (
    <>
      <h3 className="font-semibold text-muted">{t.balance(timeOf(recordAt(shown.position - 1).state.tick), timeOf(state.tick))}</h3>
      <Rows rows={[...heats.map(([name, joules]): Row => [name, megajoules(joules, largest)]), [t.residual, megajoules(energy.residual, largest), t.residualNote]]} />
    </>
  );
}

const HOUR = 3600;
/** キセノンとホウ素の値。計算しない原子炉では、そう書く（UI-13・PHY-16） */
function SlowReadings({ player: { plant, shown }, text: { values: t, reactivity: r, bwr } }: ValuesProps) {
  const now = inspect(plant, shown.state);
  if (now.type === 'bwr') return <p className="mt-1 text-muted">{bwr.reactivity.noSlow}</p>;
  const { slow, rodsOut } = now;
  const goal = controlOf(shown.state.controls, 'boron');
  if (slow === null || typeof goal !== 'number') return <p className="mt-1 text-muted">{r.noSlow}</p>;
  const { fromIodine, fromFission, absorbed, decayed } = slow.rates;
  const amount = (share: number): string => fixed(share, 3);
  const hourly = (rate: number): string => signed(rate * HOUR, 3);
  return (
    <>
      <h3 className="mt-1 font-semibold text-muted">{t.slow}</h3>
      <Rows
        rows={[
          [t.rodsOut, reactivity(rodsOut), t.rodsOutNote],
          [t.iodine, amount(slow.iodine)],
          [t.xenon, amount(slow.xenon)],
          [t.boron, `${concentration(slow.boron)} ppm`],
          [t.boronGoal, `${concentration(goal)} ppm`],
        ]}
      />
      <h3 className="mt-1 font-semibold text-muted">{t.rates}</h3>
      <Rows
        rows={[
          [t.fromIodine, hourly(fromIodine)],
          [t.fromFission, hourly(fromFission)],
          [t.absorbed, hourly(-absorbed)],
          [t.decayed, hourly(-decayed)],
        ]}
      />
    </>
  );
}

const power = (watts: number): string => `${megawatts(watts)} MW`;
const pwrRows = ({ fuelToWater, waterToSteam, turbine, dump, electric, inlet, outlet, steamSide, flow, pressurizerWater }: ReadingsOf<'pwr'>, efficiency: Row, { values: t }: Text): readonly Row[] => [
  [t.fuelToWater, power(fuelToWater)],
  [t.waterToSteam, power(waterToSteam)],
  [t.turbine, power(turbine)],
  [t.dump, power(dump)],
  [t.waste, power(turbine - electric + dump), t.wasteNote],
  efficiency,
  [t.inlet, celsius(inlet, 1)],
  [t.outlet, celsius(outlet, 1)],
  [t.steamSide, celsius(steamSide, 1)],
  [t.flow, percent(flow, 1)],
  [t.pressurizerWater, cubicMetres(pressurizerWater)],
];
const bwrRows = ({ fuelToWater, steamToWater, turbine, bypass, relief, electric, valve, valveGoal, flow, exitQuality, balancedVoid }: ReadingsOf<'bwr'>, efficiency: Row, { values: t, bwr: { values: b } }: Text): readonly Row[] => [
  [t.fuelToWater, power(fuelToWater)],
  [b.steamToWater, power(steamToWater)],
  [t.turbine, power(turbine)],
  [b.bypass, power(bypass)],
  [b.relief, power(relief)],
  [t.waste, power(turbine - electric + bypass), b.wasteNote],
  efficiency,
  [b.valve, percent(valve, 1)],
  [b.valveGoal, percent(valveGoal, 1), b.valveGoalNote],
  [b.flow, percent(flow, 1)],
  [b.exitQuality, percent(exitQuality, 1)],
  [b.balancedVoid, percent(balancedVoid, 1), b.balancedVoidNote],
];
/** 図と同じ瞬間の、計測に無い値 */
function Readings({ player: { plant, shown }, text }: ValuesProps) {
  const { values: t } = text;
  const { rated, trips } = plant;
  const now = inspect(plant, shown.state);
  const efficiency: Row = [t.efficiency, percent(rated.electric / rated.power, 1), t.efficiencyNote];
  return (
    <>
      <h3 className="mt-1 font-semibold text-muted">{t.now}</h3>
      <Rows rows={now.type === 'bwr' ? bwrRows(now, efficiency, text) : pwrRows(now, efficiency, text)} />
      <p className="mt-1 text-muted">
        {'lowPressure' in trips
          ? t.trips(percent(trips.power, 0), pressure(trips.highPressure), pressure(trips.lowPressure), percent(trips.flow, 0))
          : text.bwr.values.trips(percent(trips.power, 0), pressure(trips.highPressure, 3))}
        {shown.state.controls.autoScram ? null : <span className="text-changed"> {t.tripsOff}</span>}
      </p>
    </>
  );
}

interface ValuesPanelProps {
  readonly handle: PlayerHandle;
  readonly experiment: ExperimentHandle;
  readonly tab: Tab;
  readonly onTab: (tab: Tab) => void;
  readonly text: Text;
}

/** 詳しい値の欄（UI-08・5.10）。 */
export function ValuesPanel({ handle, experiment, tab, onTab, text }: ValuesPanelProps) {
  const { title, names } = text.tabs;
  const draw = () => {
    if (tab === 'history') return <HistoryPanel {...handle} text={text} />;
    if (tab === 'rebuild') return <RebuildPanel {...handle} {...experiment} text={text} />;
    if (tab === 'compare') return <ComparePanel {...handle} {...experiment} text={text} />;
    return (
      <>
        <Balance {...handle} text={text} />
        <Readings {...handle} text={text} />
        <SlowReadings {...handle} text={text} />
      </>
    );
  };
  return (
    <Panel title={title} area="values" scrolls tools={<Segments label={title} current={tab} choices={TABS.map((key) => ({ key, label: names[key] }))} onChoose={onTab} />}>
      <div className="text-xs leading-4.5">{draw()}</div>
    </Panel>
  );
}
