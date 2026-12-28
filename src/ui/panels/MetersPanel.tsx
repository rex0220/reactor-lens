import { inspect } from '../../engine/pwr-only';
import type { Text } from '../../text';
import { celsius, difference, fixed, megawatts, percent, pressure, reactivity, signed } from '../../text/format';
import type { Player } from '../model/player';

/** 計測（UI-07）。図と同じ瞬間の値を出す（5.5）。 */
export function MetersPanel({ player: { plant, shown }, text: { meters: t } }: { readonly player: Player; readonly text: Text }) {
  const { power, neutron, decayPower, electric, reactivity: rho, fuel, water, pressure: primary, boilingMargin, boilingPoint } = inspect(plant, shown.state);
  const { rated, kinetics } = plant;
  const rows: readonly { readonly label: string; readonly value: string; readonly note: string }[] = [
    { label: t.power, value: `${megawatts(power)} MWt`, note: t.powerNote(percent(power / rated.power, 1), percent(neutron, 1), megawatts(decayPower)) },
    { label: t.electric, value: `${megawatts(electric)} MWe`, note: t.electricNote(percent(electric / rated.electric, 1)) },
    { label: t.reactivity, value: reactivity(rho.total), note: t.reactivityNote(signed(rho.total / kinetics.delayedFraction, 3), fixed(kinetics.delayedFraction * 1e5, 0)) },
    { label: t.fuel, value: celsius(fuel, 0), note: t.fuelNote(celsius(water, 1)) },
    { label: t.pressure, value: pressure(primary), note: t.pressureNote(pressure(rated.pressure)) },
    { label: t.margin, value: difference(boilingMargin, 1), note: t.marginNote(celsius(boilingPoint, 1)) },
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
