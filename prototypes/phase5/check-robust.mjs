// 12 個の値を ±20% 増減した組み合わせ（TST-22、付録 H.3）。使い方: … check-robust.mjs step|zero|night|dilute 何個おき 組 組の数 [1 秒の刻みの数]
import { build, celsius, DROP, eventText, goalOf, heatFlows, HOUR, nightOps, run, thermalPower } from './model.mjs';
const { TWELVE } = await import(new URL('../../tests/helpers.ts', import.meta.url));
const [kind, every, part, parts, tps = 200] = [process.argv[2], ...process.argv.slice(3).map(Number)];
const night = kind === 'night' || kind === 'dilute';
const seen = {};
const see = (key, value) => { seen[key] ??= [Infinity, -Infinity]; seen[key] = [Math.min(seen[key][0], value), Math.max(seen[key][1], value)]; };
const tally = {};
for (let mask = 0, i = 0; mask < 4096; mask += every, i += 1) {
  if (i % parts !== part) continue;
  const corner = TWELVE.map(([path, low, high], bit) => [path, (mask >> bit) & 1 ? high : low]);
  const plant = build({ night, tps, changes: [...corner, ...(kind === 'zero' ? [['core.doppler', 0], ['core.moderator', 0]] : [])] });
  const T = plant.ticksPerSecond;
  let [low, off, late, turns, last, bottom, cold, out, short, shortFor, top] = [9, 0, 0, 0, 0, 1, 999, 0, 0, 0, 0];
  const { state, events, why } = run(plant, night ? nightOps({ boron: kind === 'dilute' ? 740 : null }) : DROP, night ? 24 * HOUR : HOUR, (now) => {
    const at = now.tick / T;
    const { way } = now.rodControl;
    if (way !== 0 && way !== last) { if (last !== 0) turns += 1; last = way; }
    low = Math.min(low, now.neutron); top = Math.max(top, now.neutron); bottom = Math.min(bottom, now.rod);
    if (now.rod === 0) out += 1;
    const gap = Math.abs(now.water - goalOf(plant, now.load));
    off = Math.max(off, gap);
    if (at > 600) late = Math.max(late, gap);
    if (night && at > 8 * HOUR) { cold = Math.min(cold, celsius(now.water)); const lack = now.load - heatFlows(plant, now, now.load).turbine / plant.rated.power; if (lack > 1e-9) { shortFor += 1; short = Math.max(short, lack); } }
  });
  const name = `${why ?? '終わりまで'} ${events.map(({ kind: k, end = '' }) => k + end).join(',')}`;
  tally[name] = (tally[name] ?? 0) + 1;
  see('核分裂の底', low * 100); see('核分裂の山', top * 100); see('終わりの熱出力', thermalPower(plant.kinetics, state.neutron, state.decay) * 100); see('終わりの差', state.water - goalOf(plant, state.load)); see('差の最大', off); see('10 分後からの差の最大', late); see('終わりの棒', state.rod * 100); see('棒の底', bottom * 100); see('向き', turns);
  if (night) { see('戻してからの水の底', cold); see('抜けたまま（分）', out / T / 60); see('足りない（分）', shortFor / T / 60); see('足りない最大', short * 100); const limit = events.find(({ kind: k }) => k === 'rod-limit'); if (limit) see('初めに抜ききった（時間）', limit.at / HOUR); }
}
console.log(JSON.stringify({ seen, tally }));
