import { inspect, readRodControl, readStartup, type StartupReadings } from '../../engine';
import { multipleText, tenfoldText, type Text } from '../../text';
import { celsius, difference, fixed, megawatts, percent, pressure, reactivity, signed, writerFor } from '../../text/format';
import type { Player } from '../model/player';
import { Said } from './Said';

interface Meter {
  readonly label: string;
  readonly value: string;
  readonly note: string;
}
/** 添える字を書かないときも、1 行ぶんの高さを残す */
const BLANK = '\u00a0';
/** 中性子の倍率。起動の原子炉だけ、「沸騰までの余裕」の代わりに出す（UI-26） */
function timesMeter({ stage, times, goal }: StartupReadings, text: Text): Meter {
  const { meters: t } = text.startup;
  const below = goal === null ? t.near : t.goal(multipleText(goal, text));
  return { label: t.times, value: t.value(multipleText(times, text)), note: { below, rising: t.rising, hot: t.hot }[stage] };
}
/** 反応度に添える、10 倍になるまでの時間（UI-26） */
function paceNote(readings: StartupReadings, text: Text): string {
  const told = tenfoldText(readings, text);
  if (told === null) return BLANK;
  return told.kind === 'time' ? text.startup.meters.tenfold(told.text) : told.text;
}

/** 計測（UI-07・UI-20・UI-26・UI-30）。図と同じ瞬間の値を出す（5.5）。 */
export function MetersPanel({ player: { plant, shown }, text }: { readonly player: Player; readonly text: Text }) {
  const { meters: t, bwr } = text;
  const now = inspect(plant, shown.state);
  const { power, neutron, decayPower, electric, reactivity: rho, fuel } = now;
  const { rated, kinetics } = plant;
  const [startup, control] = plant.type === 'pwr' && shown.state.type === 'pwr' ? [readStartup(plant, shown.state), readRodControl(plant, shown.state)] : [null, null];
  const write = writerFor(plant);
  /** 圧力。沸騰水型では、わずかな動きも見えるように、3 桁で書く（3B-05） */
  const pressureText = (pascals: number): string => pressure(pascals, now.type === 'bwr' ? 3 : 2);
  const pressureNote = t.pressureNote(pressureText(rated.pressure));
  const boilingNote = t.marginNote(celsius(now.boilingPoint, 1));
  /** 加圧水型の 6 つ目。起動では中性子の倍率、自動の調整では水の温度と目標に替える */
  const last = (margin: number, water: number): Meter => {
    if (startup !== null) return timesMeter(startup, text);
    if (control !== null) return { label: t.water, value: celsius(water, 1), note: t.waterNote(celsius(control.goal, 1)) };
    return { label: t.margin, value: difference(margin, 1), note: boilingNote };
  };
  const rows: readonly Meter[] = [
    { label: t.power, value: write.thermal(power), note: t.powerNote(write.share(power / rated.power), write.share(neutron), write.thermal(decayPower)) },
    { label: t.electric, value: `${megawatts(electric)} MWe`, note: t.electricNote(percent(electric / rated.electric, 1)) },
    { label: t.reactivity, value: reactivity(rho.total), note: startup === null ? t.reactivityNote(signed(rho.total / kinetics.delayedFraction, 3), fixed(kinetics.delayedFraction * 1e5, 0)) : paceNote(startup, text) },
    { label: t.fuel, value: celsius(fuel, 0), note: now.type === 'bwr' ? bwr.meters.fuelNote(celsius(plant.start.fuel, 0)) : t.fuelNote(celsius(now.water, 1)) },
    ...(now.type === 'bwr'
      ? [
          { label: bwr.meters.pressure, value: pressureText(now.pressure), note: pressureNote },
          { label: bwr.meters.void, value: percent(now.void, 1), note: boilingNote },
        ]
      : [
          { label: t.pressure, value: pressureText(now.pressure), note: pressureNote },
          last(now.boilingMargin, now.water),
        ]),
  ];
  return (
    <section aria-label={t.title} className="meters-panel rounded-md border border-line bg-panel px-2.5 py-1.5">
      <dl className="meters">
        {rows.map(({ label, value, note }) => (
          <div key={label} className="min-w-0">
            <dt className="truncate text-[0.71875rem] leading-4 text-muted">{label}</dt>
            <dd className="font-mono text-[0.9375rem] leading-5.5 font-semibold whitespace-nowrap tabular-nums max-md:text-[0.84375rem]">
              <Said text={text}>{value}</Said>
            </dd>
            <dd className="meter-note text-[0.6875rem] leading-4 text-muted">
              <Said text={text}>{note}</Said>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
