// 3 つの実験（設計書 6.7）。使い方: node --import ../phase1/hooks.mjs check-samples.mjs pit|load|boron [1 秒の刻みの数]
import { celsius, goal, HOUR, partsOf, plantOf, run, scram, set, slowOf, startOf } from './model.mjs';
export const SAMPLES = {
  pit: { boron: 10, act: scram, end: 40 * HOUR },
  load: { boron: 800, act: set({ load: 0.9 }), end: 40 * HOUR },
  boron: { boron: 800, act: goal(790), end: 0.5 * HOUR },
};
if (process.argv[1].endsWith('check-samples.mjs')) {
  const [kind, tps] = [process.argv[2], Number(process.argv[3] ?? 200)];
  const { boron, act, end } = SAMPLES[kind];
  const plant = plantOf(() => {}, tps), slow = slowOf(plant, boron);
  const highest = { neutron: [0, 0], low: [1e9, 0], high: [-1e9, 0] };
  const at = kind === 'boron' ? [0, 60, 120, 300, 386, 600, 900, 1200, 1800] : [0, 60, 150, 600, 1800, ...[1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 28, 32, 36, 40].map((h) => h * HOUR)];
  const from = Date.now();
  const { events } = run(plant, slow, [[10, act]], end, 1, (s) => {
    const t = s.tick / tps, p = partsOf(plant, slow, s);
    if (s.neutron > highest.neutron[0]) highest.neutron = [s.neutron, t];
    if (p.out < highest.low[0]) highest.low = [p.out, t];
    if (p.out > highest.high[0] && t < 2 * HOUR) highest.high = [p.out, t];
    if (at.includes(t)) console.log(`${(t / HOUR).toFixed(3)} h`, `n ${(s.neutron * 100).toFixed(3)}%`, `水 ${celsius(s.water).toFixed(2)}`, `I ${s.iodine.toFixed(3)} Xe ${s.xenon.toFixed(3)} B ${s.boron.toFixed(2)}`, Object.entries(p).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(' '));
  });
  console.log(kind, JSON.stringify(highest), events.map(([k, t]) => `${k}@${t.toFixed(2)}s=${(t / HOUR).toFixed(3)}h`).join(' / '), `${Date.now() - from} ms`);
}
