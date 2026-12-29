import { inspect } from '../../engine';
import type { Text } from '../../text';
import { celsius, difference, fixed, megawatts, percent, pressure, reactivity, signed } from '../../text/format';
import type { Player } from '../model/player';

/** 計測（UI-07・UI-20）。図と同じ瞬間の値を出す（5.5）。 */
export function MetersPanel({ player: { plant, shown }, text: { meters: t, bwr } }: { readonly player: Player; readonly text: Text }) {
  const now = inspect(plant, shown.state);
  const { power, neutron, decayPower, electric, reactivity: rho, fuel } = now;
  const { rated, kinetics } = plant;
  /** 圧力。沸騰水型では、わずかな動きも見えるように、3 桁で書く（3B-05） */
  const pressureText = (pascals: number): string => pressure(pascals, now.type === 'bwr' ? 3 : 2);
  const pressureNote = t.pressureNote(pressureText(rated.pressure));
  const boilingNote = t.marginNote(celsius(now.boilingPoint, 1));
  const rows: readonly { readonly label: string; readonly value: string; readonly note: string }[] = [
    { label: t.power, value: `${megawatts(power)} MWt`, note: t.powerNote(percent(power / rated.power, 1), percent(neutron, 1), megawatts(decayPower)) },
    { label: t.electric, value: `${megawatts(electric)} MWe`, note: t.electricNote(percent(electric / rated.electric, 1)) },
    { label: t.reactivity, value: reactivity(rho.total), note: t.reactivityNote(signed(rho.total / kinetics.delayedFraction, 3), fixed(kinetics.delayedFraction * 1e5, 0)) },
    { label: t.fuel, value: celsius(fuel, 0), note: now.type === 'bwr' ? bwr.meters.fuelNote(celsius(plant.start.fuel, 0)) : t.fuelNote(celsius(now.water, 1)) },
    ...(now.type === 'bwr'
      ? [
          { label: bwr.meters.pressure, value: pressureText(now.pressure), note: pressureNote },
          { label: bwr.meters.void, value: percent(now.void, 1), note: boilingNote },
        ]
      : [
          { label: t.pressure, value: pressureText(now.pressure), note: pressureNote },
          { label: t.margin, value: difference(now.boilingMargin, 1), note: boilingNote },
        ]),
  ];
  return (
    <section aria-label={t.title} className="meters-panel rounded-md border border-line bg-panel px-2.5 py-1.5">
      <dl className="meters">
        {rows.map(({ label, value, note }) => (
          <div key={label} className="min-w-0">
            <dt className="truncate text-[0.71875rem] leading-4 text-muted">{label}</dt>
            <dd className="font-mono text-[0.9375rem] leading-5.5 font-semibold whitespace-nowrap tabular-nums max-md:text-[0.84375rem]">{value}</dd>
            <dd className="meter-note text-[0.6875rem] leading-4 text-muted">{note}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
