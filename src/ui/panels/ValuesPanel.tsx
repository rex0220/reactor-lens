import { type Energy, type EnergyOf, inspect, readRodControl, readStartup, type ReactorType, type ReadingsOf, type RodControlReadings } from '../../engine';
import { controlOf } from '../../share/experiment';
import { type Tab, TABS } from '../../share/look';
import { multipleText, rodRuleOf, tenfoldText, type Text } from '../../text';
import { celsius, clock, concentration, cubicMetres, difference, fixed, knobPercent, megajoules, percent, type PowerWriter, pressure, reactivity, signed, smallJoules, writerFor } from '../../text/format';
import type { ExperimentHandle } from '../hooks/use-experiment';
import type { PlayerHandle } from '../hooks/use-player';
import type { Player } from '../model/player';
import { Segments } from './Button';
import { ComparePanel } from './ComparePanel';
import { HistoryPanel } from './HistoryPanel';
import { Panel } from './Panel';
import { RebuildPanel } from './RebuildPanel';
import { Said } from './Said';

type Row = readonly [name: string, value: string, note?: string];
/** `isWordy` なら、値に文が入るので、狭い欄では折り返す */
function Rows({ rows, text, isWordy = false }: { readonly rows: readonly Row[]; readonly text: Text; readonly isWordy?: boolean }) {
  return (
    <dl className="readings">
      {rows.map(([name, value, note]) => (
        <div key={name} title={note} className="flex flex-wrap justify-between gap-x-2 border-b border-raised">
          <dt className="text-muted">{name}</dt>
          <dd className={`ml-auto font-mono ${isWordy ? 'text-right' : 'whitespace-nowrap'} tabular-nums`}>
            <Said text={text}>{value}</Said>
          </dd>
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
  const write = plant.startup === null ? megajoules : smallJoules;
  return (
    <>
      <h3 className="font-semibold text-muted">{t.balance(timeOf(recordAt(shown.position - 1).state.tick), timeOf(state.tick))}</h3>
      <Rows text={text} rows={[...heats.map(([name, joules]): Row => [name, write(joules, largest)]), [t.residual, write(energy.residual, largest), t.residualNote]]} />
    </>
  );
}

const HOUR = 3600;
/** キセノンとホウ素の値。計算しない原子炉では、そう書く（UI-13・PHY-16） */
function SlowReadings({ player: { plant, shown }, text }: ValuesProps) {
  const { values: t, reactivity: r, bwr } = text;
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
        text={text}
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
        text={text}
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

/** 起動の原子炉だけの値（8.8）。源と釣り合う量と、10 倍になるまでの時間は、出さないときに、わけを書く */
function StartupReadings({ player: { plant, shown }, text }: ValuesProps) {
  if (plant.type !== 'pwr' || shown.state.type !== 'pwr') return null;
  const readings = readStartup(plant, shown.state);
  if (readings === null) return null;
  const { startup, meters } = text;
  const { values: t } = startup;
  const { stage, times, goal } = readings;
  const { delayedFraction } = plant.kinetics;
  const missing = { below: t.near, rising: t.rising, hot: t.hot }[stage];
  const { reactivity: rho } = inspect(plant, shown.state);
  return (
    <>
      <h3 className="mt-1 font-semibold text-muted">{t.title}</h3>
      <Rows
        isWordy
        text={text}
        rows={[
          [t.times, startup.times(multipleText(times, text))],
          [t.goal, goal === null ? missing : startup.times(multipleText(goal, text)), t.goalNote],
          [t.tenfold, tenfoldText(readings, text)?.text ?? (shown.state.scram === null ? t.unknown : t.scrammed)],
          [t.ratio, meters.reactivityNote(signed(rho.total / delayedFraction, 3), fixed(delayedFraction * 1e5, 0))],
          [t.zeroRod, knobPercent(plant.reactivity.zeroRod)],
        ]}
      />
    </>
  );
}

type Motion = keyof Text['values']['rodControl']['motions'];
/** 自動の調整が、制御棒をどう動かしているか */
function motionOf({ isAuto, way, stuck }: RodControlReadings, isScrammed: boolean): Motion {
  if (isScrammed) return 'scrammed';
  if (!isAuto) return 'manual';
  if (stuck !== null) return `stuck-${stuck}`;
  return way === 0 ? 'still' : way > 0 ? 'in' : 'out';
}
/** 制御棒の自動の調整を計算する原子炉だけの値と、その決まり（9.8） */
function RodControlValues({ player: { plant, shown }, text }: ValuesProps) {
  if (plant.type !== 'pwr' || shown.state.type !== 'pwr') return null;
  const [control, rule] = [readRodControl(plant, shown.state), rodRuleOf(plant)];
  if (control === null || plant.rodControl === null || rule === null) return null;
  const { values, meters } = text;
  const t = values.rodControl;
  const { noLoad, slope } = plant.rodControl;
  const { boilingMargin, boilingPoint } = inspect(plant, shown.state);
  const gap = (kelvins: number): string => `${signed(kelvins, 2)} ℃`;
  return (
    <>
      <h3 className="mt-1 font-semibold text-muted">{t.title}</h3>
      <Rows
        isWordy
        text={text}
        rows={[
          [t.goal, celsius(control.goal, 1), t.goalNote(celsius(noLoad, 1), celsius(noLoad + slope, 1))],
          [t.error, gap(control.error)],
          [t.lead, gap(control.lead), t.leadNote],
          [t.total, gap(control.total), t.totalNote],
          [t.motion, t.motions[motionOf(control, shown.state.scram !== null)]],
          [t.load, percent(shown.state.load, 1)],
          [meters.margin, difference(boilingMargin, 1), meters.marginNote(celsius(boilingPoint, 1))],
        ]}
      />
      <p className="mt-1 text-muted">{t.rule(rule)}</p>
    </>
  );
}

const pwrRows = ({ fuelToWater, waterToSteam, turbine, dump, electric, inlet, outlet, steamSide, flow, pressurizerWater }: ReadingsOf<'pwr'>, efficiency: Row, { values: t }: Text, { heat: power }: PowerWriter): readonly Row[] => [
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
const bwrRows = ({ fuelToWater, steamToWater, turbine, bypass, relief, electric, valve, valveGoal, flow, exitQuality, balancedVoid }: ReadingsOf<'bwr'>, efficiency: Row, { values: t, bwr: { values: b } }: Text, { heat: power }: PowerWriter): readonly Row[] => [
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
  const write = writerFor(plant);
  /** 起動では、起動の条件（25%）を先に越える（PHY-29） */
  const startupPower = 'startupPower' in trips ? trips.startupPower : null;
  const now = inspect(plant, shown.state);
  const efficiency: Row = [t.efficiency, percent(rated.electric / rated.power, 1), t.efficiencyNote];
  return (
    <>
      <h3 className="mt-1 font-semibold text-muted">{t.now}</h3>
      <Rows text={text} rows={now.type === 'bwr' ? bwrRows(now, efficiency, text, write) : pwrRows(now, efficiency, text, write)} />
      <p className="mt-1 text-muted">
        {'lowPressure' in trips
          ? t.trips(percent(startupPower ?? trips.power, 0), pressure(trips.highPressure), pressure(trips.lowPressure), percent(trips.flow, 0))
          : text.bwr.values.trips(percent(trips.power, 0), pressure(trips.highPressure, 3))}
        {startupPower === null ? null : ` ${text.startup.values.trips(percent(startupPower, 0), percent(trips.power, 0))}`}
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
        <StartupReadings {...handle} text={text} />
        <RodControlValues {...handle} text={text} />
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
