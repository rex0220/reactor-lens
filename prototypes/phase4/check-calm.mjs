// 熱が出た後の「落ち着いている」（設計書 8.9、付録 G.10）。いまの条件が当てはまる間と、その後の動き。収支の残りも見る
import { build, balanced, pcm, rho, run, thermalPower } from './model.mjs';
const { inspect } = await import(new URL('../../src/engine/index.ts', import.meta.url));
const { storesOf } = await import(new URL('../../src/explain/digest.ts', import.meta.url));
const cases = {
  '始めのまま': [[], 1200],
  '60% で止める': [[[10, { rod: 0.6 }]], 1800],
  '42.5% で止める': [[[10, { rod: 0.425 }]], 10800],
  '42% → 負荷 5% → 10%': [[[10, { rod: 0.42 }], [3600, { load: 0.05 }], [5400, { load: 0.1 }]], 9000],
};
for (const [name, [ops, seconds]] of Object.entries(cases)) {
  const made = build();
  const { plant } = made;
  const spans = [];
  let since = null;
  let powerAt = null;
  run(made, ops, seconds, (now) => {
    if (now.tick % 20 !== 0) return;
    const readings = inspect(plant, now);
    const quiet = Math.abs(readings.reactivity.total) < 1e-6 && Object.values(storesOf(readings)).every((rate) => Math.abs(rate) < 0.5e6);
    if (quiet && since === null) [since, powerAt] = [now.tick / 200, readings.power];
    if (!quiet && since !== null) { if (now.tick / 200 - since >= 10) spans.push(`${since.toFixed(0)}〜${(now.tick / 200).toFixed(0)} 秒（${(powerAt / 3e7).toPrecision(3)} → ${(readings.power / 3e7).toPrecision(3)}%）`); since = null; }
    if (now.tick === seconds * 200 && since !== null) spans.push(`${since.toFixed(0)} 秒〜（${(powerAt / 3e7).toPrecision(3)} → ${(readings.power / 3e7).toPrecision(3)}%、いま ${pcm(readings.reactivity.total).toFixed(3)} pcm）`);
  });
  console.log(`${name}: ${spans.join('、') || 'なし'}`);
}
