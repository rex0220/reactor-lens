// 負荷をかけたときの、水の温度と加圧器の水の量（設計書 8.7、付録 G.7）。棒は 42% のまま、1 時間後から負荷をかける
import { build, run } from './model.mjs';
const { waterVolume } = await import(new URL('../../src/engine/pressurizer.ts', import.meta.url));
const { TWELVE } = await import(new URL('../../tests/helpers.ts', import.meta.url));
const cornerOf = (mask) => TWELVE.map(([path, low, high], bit) => [path, (mask >> bit) & 1 ? high : low]);
const part = process.argv[2];
const CASES = part === 'standard' ? [['標準', []]] : [[`組 ${part}`, cornerOf(Number(part))]];
for (const [name, changes] of CASES) for (const load of [0.05, 0.08, 0.1]) {
  const made = build({ changes });
  const { plant } = made;
  let least = Infinity;
  const { state, why } = run(made, [[10, { rod: 0.42 }], [3600, { load: Math.min(load, 0.05) }], [5400, { load }]], 7200, (now) => { if (now.tick > 720000) least = Math.min(least, waterVolume(plant, now.water)); });
  console.log(`${name} 負荷 ${load * 100}%: ${why ?? '最後まで'}  核分裂 ${(state.neutron * 100).toFixed(2)}%  水 ${(state.water - plant.start.water).toFixed(2)} ℃  加圧器の水 始め ${waterVolume(plant, plant.start.water).toFixed(2)} → 最小 ${least.toFixed(2)}、終わり ${waterVolume(plant, state.water).toFixed(2)} m³  圧力 ${(state.pressure / 1e6).toFixed(3)} MPa`);
}
