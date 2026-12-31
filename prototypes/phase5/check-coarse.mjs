// 0.1 秒の刻みで計算してよいか（TST-22、P112、付録 H.2）。合否に使う値を、9.7 の表と同じ期間・同じ決め方で測り、5 ミリ秒と比べる
// 使い方: … check-coarse.mjs [組 [薄める濃度]] …。組は 12 桁の 2 進の番号で、-1 が標準。0 を付けると薄めない。省くと、標準を両方。list で、比べる 37 件を並べる
import { build, goalOf, heatFlows, HOUR, nightOps, run } from './model.mjs';
const { TWELVE } = await import(new URL('../../tests/helpers.ts', import.meta.url));
// 標準、511 個おきの 9 通り、合否に使う値がいちばん大きい（小さい）組（check-all の結果から。付録 H.3）
const SPREAD = [-1, ...Array.from({ length: 9 }, (_, index) => index * 511)];
const NEAR = { 0: [1046, 111, 121, 6, 127, 1030, 1036, 1064, 114, 126, 1088], 740: [1131, 21, 18, 1094, 1072, 116] };
const BACK = 8 * HOUR;
function measure(mask, boron, tps) {
  const plant = build({ night: true, tps, changes: mask < 0 ? [] : TWELVE.map(([path, low, high], bit) => [path, (mask >> bit) & 1 ? high : low]) });
  let [gap, drop, lack, lackFor, bottom, morning] = [0, 0, 0, 0, 1, null];
  const { state, events } = run(plant, nightOps({ boron: boron || null }), 12 * HOUR, (now) => {
    const time = now.tick / tps;
    const error = now.water - goalOf(plant, now.load);
    if (time > 600) gap = Math.max(gap, Math.abs(error));
    if (time > BACK) drop = Math.min(drop, error);
    if (time === BACK + 600) morning = now.rod * 100;
    bottom = Math.min(bottom, now.rod);
    const short = now.load - heatFlows(plant, now, now.load).turbine / plant.rated.power;
    if (short > 1e-9) { lackFor += 1 / tps; lack = Math.max(lack, short); }
  });
  const limits = events.filter(({ kind }) => kind === 'rod-limit').map(({ at }) => at);
  return { kinds: events.map(({ kind, end = '' }) => kind + end).join(','), 朝に抜ききる秒: limits.find((at) => at > BACK) ?? 0, '8 時間 10 分の棒': morning, 戻してからの差の底: drop, '10 分後からの差の大きさ': gap, '足りない 分': lackFor / 60, '足りない ポイント': lack * 100, 棒の底: bottom * 100, 終わりの棒: state.rod * 100, 終わりの差: state.water - goalOf(plant, state.load) };
}
const args = process.argv.slice(2);
if (args[0] === 'list') for (const boron of [0, 740]) for (const mask of [...SPREAD, ...NEAR[boron]]) console.log(mask, boron);
else for (const [mask, boron] of args.length > 0 ? [[Number(args[0]), Number(args[1] ?? 0)]] : [[-1, 0], [-1, 740]]) {
  const [{ kinds, ...coarse }, { kinds: same, ...fine }] = [measure(mask, boron, 10), measure(mask, boron, 200)];
  console.log(mask < 0 ? '標準' : `組 ${mask}`, boron || '薄めない', kinds === same ? '同じできごと' : `違うできごと ${kinds} / ${same}`, Object.keys(fine).map((key) => `${key} ${coarse[key].toFixed(4)} / ${fine[key].toFixed(4)}（${Math.abs(coarse[key] - fine[key]).toFixed(4)}）`).join('、'));
}
