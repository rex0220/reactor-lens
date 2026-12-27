// 12 個の値を ±20% 増減した、63 個おきの 66 通り（TST-07）。ホウ素の実験は、効き目と薄める速さも ±20% した 264 通りも見る。
// 使い方: node --import ../phase1/hooks.mjs check-robust.mjs pit|load|boron 組 組の数
import { SAMPLES } from './check-samples.mjs';
import { cornerOf, HOUR, partsOf, plantOf, run, slowOf, VALUES } from './model.mjs';
const [kind, part, parts] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
const { boron, act, end } = SAMPLES[kind];
const out = [];
let count = 0;
for (let mask = 0; mask < 4096; mask += 63) for (let extra = 0; extra < (kind === 'boron' ? 5 : 1); extra += 1) {
  if (count++ % parts !== part) continue;
  const plant = plantOf(cornerOf(mask), 10);
  const slow = slowOf(plant, boron, extra === 0 ? {} : { boronWorth: VALUES.boronWorth * (extra & 1 ? 1.2 : 0.8), dilution: VALUES.dilution * (extra & 2 ? 1.2 : 0.8) });
  const seen = { mask, extra, low: 1e9, lowAt: 0, peak: -99, dip: 99, last: 0, highest: 0 };
  const { state, events } = run(plant, slow, [[10, act]], end, kind === 'boron' ? 0.1 : 60, (s) => {
    const [t, rise] = [s.tick / 10, s.water - plant.start.water];
    const { out: margin } = partsOf(plant, slow, s);
    if (margin < seen.low) [seen.low, seen.lowAt] = [margin, t / HOUR];
    seen.end = margin;
    if (t <= HOUR / 2) seen.peak = Math.max(seen.peak, rise); else seen.dip = Math.min(seen.dip, rise);
    seen.last = rise; seen.highest = Math.max(seen.highest, s.neutron);
  });
  out.push({ ...seen, done: state.tick / 10 >= end, neutron: state.neutron, events });
}
console.log(JSON.stringify(out));
