// 「夜に下げて、朝に戻す」を 12 時間まで進め、TST-22 の合否に使う値を測る（付録 H.3）。0.1 秒の刻み。使い方: … check-night.mjs 何個おき（relevant なら、使われない逃がし弁とポンプの 2 つを除いた 1,024 通り） 組 組の数 [薄める濃度]
import { build, celsius, goalOf, heatFlows, HOUR, nightOps, run } from './model.mjs';
const { TWELVE } = await import(new URL('../../tests/helpers.ts', import.meta.url));
const isRelevant = process.argv[2] === 'relevant';
const every = isRelevant ? 1 : Number(process.argv[2]);
const [part, parts] = process.argv.slice(3, 5).map(Number);
const UNUSED = (1 << 8) | (1 << 10); // pressurizer.reliefFlow・primary.coastdown
const boron = process.argv[5] ? Number(process.argv[5]) : null;
const [seen, tally] = [{}, {}];
const see = (key, value) => { seen[key] ??= [Infinity, -Infinity]; seen[key] = [Math.min(seen[key][0], value), Math.max(seen[key][1], value)]; };
for (let mask = 0, i = 0; mask < 4096; mask += every) {
  if (isRelevant && (mask & UNUSED) !== 0) continue;
  i += 1;
  if (i % parts !== part) continue;
  const plant = build({ night: true, tps: 10, changes: TWELVE.map(([path, low, high], bit) => [path, (mask >> bit) & 1 ? high : low]) });
  let [out, morning] = [false, 0];
  let [low, drop, short, shortFor, from, to] = [1, 0, 0, 0, null, null];
  const { state, events, why } = run(plant, nightOps({ boron }), 12 * HOUR, (now) => {
    const at = now.tick / 10;
    if (at === 8 * HOUR + 600) { out = now.rod === 0; morning = now.rod; }
    if (at === 600) see('10 分の棒', now.rod * 100);
    if (at === 8 * HOUR) { see('8 時間の棒', now.rod * 100); see('8 時間の差', now.water - goalOf(plant, now.load)); see('夜の棒の底', low * 100); }
    if (at < 8 * HOUR) low = Math.min(low, now.rod);
    else {
      drop = Math.min(drop, now.water - goalOf(plant, now.load));
      const lack = now.load - heatFlows(plant, now, now.load).turbine / plant.rated.power;
      if (lack > 1e-9) { shortFor += 0.1; short = Math.max(short, lack); from ??= at; to = at; }
    }
  });
  if (morning > 0) see('戻して 10 分後の棒', morning * 100);
  const limits = events.filter(({ kind }) => kind === 'rod-limit').map(({ at }) => at);
  tally[`${why ?? '終わりまで'} ${events.map(({ kind, end = '' }) => kind + end).join(',')}`] = (tally[`${why ?? '終わりまで'} ${events.map(({ kind, end = '' }) => kind + end).join(',')}`] ?? 0) + 1;
  const kind = `夜に抜ききる ${limits.some((at) => at < 8 * HOUR)}、戻して 10 分後に抜けたまま ${out}`;
  tally[kind] = (tally[kind] ?? 0) + 1;
  if (limits.length > 0) see('最後に抜ききった（戻し始めてからの秒）', limits.at(-1) - 8 * HOUR);
  see('戻してからの、目標との差の底', drop); see('足りない（分）', shortFor / 60); see('足りない最大', short * 100); see('12 時間の棒', state.rod * 100); see('12 時間の差', state.water - goalOf(plant, state.load));
  if (from !== null) { see('足りなくなった（戻し始めてからの分）', from / 60 - 480); see('足りるようになった（分）', to / 60 - 480); }
}
console.log(JSON.stringify({ seen, tally }));
