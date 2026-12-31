// 12 個の値を ±20% 増減した 4,096 通りの全部で、TST-22 の合否に使う値を測る（設計書 9.7、付録 H.3）。使われなかった値だけが違う組は、長いテストと同じ道具で省く
// 使い方: … check-all.mjs step|zero|night|dilute 組 組の数。JSON で出る。まとめるのは sum.mjs
import { build, DROP, goalOf, heatFlows, HOUR, nightOps, run, thermalPower } from './model.mjs';
const { TWELVE } = await import(new URL('../../tests/helpers.ts', import.meta.url));
const { cover, together, watchUse } = await import(new URL('../../tests/checks/unused.ts', import.meta.url));
const [kind, part, parts] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
const night = kind === 'night' || kind === 'dilute';
const [seconds, tps] = [night ? 12 * HOUR : kind === 'step' ? 600 : HOUR, night ? 10 : 200];
const BACK = 8 * HOUR;
const [seen, tally] = [{}, {}];
const see = (key, value) => { seen[key] ??= [Infinity, -Infinity]; seen[key] = [Math.min(seen[key][0], value), Math.max(seen[key][1], value)]; };
const count = (key, n = 1) => { tally[key] = (tally[key] ?? 0) + n; };
const from = process.cpuUsage().user;
const runs = cover(together(part, parts), (mask) => {
  const plant = build({ night, tps, changes: [...TWELVE.map(([path, low, high], bit) => [path, (mask >> bit) & 1 ? high : low]), ...(kind === 'zero' ? [['core.doppler', 0], ['core.moderator', 0]] : [])] });
  const use = watchUse(plant);
  const at = {};
  let [turns, last, gap, low, high, bottom, drop, lackFor, lack, lackFrom, lackTo, late] = [0, 0, 0, 9, 0, 1, 0, 0, 0, null, null, 0];
  const { state, events, why } = run(plant, night ? nightOps({ boron: kind === 'dilute' ? 740 : null }) : DROP, seconds, (now) => {
    use.see(now);
    const time = now.tick / tps;
    const { way } = now.rodControl;
    if (way !== 0 && way !== last) { if (last !== 0) turns += 1; last = way; }
    const error = now.water - goalOf(plant, now.load);
    if (time === 600 || time === BACK || time === BACK + 600) at[time] = { rod: now.rod * 100, error };
    if (time > 600) { gap = Math.max(gap, Math.abs(error)); low = Math.min(low, now.neutron); high = Math.max(high, now.neutron); }
    bottom = Math.min(bottom, now.rod);
    if (!night) return;
    if (time > BACK) drop = Math.min(drop, error);
    if (time > 11 * HOUR) late = Math.max(late, Math.abs(error));
    const short = now.load - heatFlows(plant, now, now.load).turbine / plant.rated.power; // 全期間で見る（5RA-03）
    if (short > 1e-9) { lackFor += 1 / tps; lack = Math.max(lack, short); lackFrom ??= time; lackTo = time; }
  });
  const limits = events.filter((event) => event.kind === 'rod-limit').map((event) => event.at);
  const write = () => {
    count(`${why ?? '終わりまで'} ${events.map((event) => event.kind + (event.end ?? '')).join(',') || 'できごと無し'}`);
    see('終わりの熱出力', thermalPower(plant.kinetics, state.neutron, state.decay) * 100); see('終わりの差', state.water - goalOf(plant, state.load)); see('終わりの棒', state.rod * 100); see('向き', turns); see('棒の底', bottom * 100);
    if (kind !== 'step') { see('10 分後からの、差の大きさ', gap); see('10 分後からの、核分裂の出力の底', low * 100); see('10 分後からの、核分裂の出力の山', high * 100); }
    if (!night) return;
    count(`夜に抜ききる ${limits.some((time) => time < BACK)}`);
    see('10 分の棒', at[600].rod); see('8 時間の棒', at[BACK].rod); see('戻して 10 分後の棒', at[BACK + 600].rod); see('戻してからの、差の底', drop); see('最後の 1 時間の、差の大きさ', late); see('足りない（分）', lackFor / 60); see('足りない最大', lack * 100);
    if (limits.some((time) => time > BACK)) see('朝に抜ききった（戻し始めてからの秒）', limits.at(-1) - BACK);
    if (lackFrom !== null) { see('足りなくなった（戻し始めてからの分）', (lackFrom - BACK) / 60); see('足りるようになった（分）', (lackTo - BACK) / 60); }
  };
  return { unused: use.unused(), write };
});
count('（計算した数）', runs);
count('（CPU の秒）', Math.round((process.cpuUsage().user - from) / 1e6));
console.log(JSON.stringify({ seen, tally }));
