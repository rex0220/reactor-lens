// 0.1 秒の刻みで計算してよいか（TST-22、P112、付録 H.2）。合否に使う値を、5 ミリ秒と比べる。標準の値（-1）と、511 個おきの 9 通り（0〜8）
// 使い方: … check-coarse.mjs [初めの番号 終わりの番号]。省くと、標準の値だけ
import { build, goalOf, heatFlows, HOUR, nightOps, run } from './model.mjs';
const { TWELVE } = await import(new URL('../../tests/helpers.ts', import.meta.url));
const [first, last] = [Number(process.argv[2] ?? -1), Number(process.argv[3] ?? process.argv[2] ?? -1)];
const BACK = 8 * HOUR;
function measure(changes, boron, tps) {
  const plant = build({ night: true, tps, changes });
  let [drop, lack, lackFor, bottom] = [0, 0, 0, 1];
  const { state, events } = run(plant, nightOps({ boron }), 12 * HOUR, (now) => {
    bottom = Math.min(bottom, now.rod);
    if (now.tick / tps <= BACK) return;
    drop = Math.min(drop, now.water - goalOf(plant, now.load));
    const short = now.load - heatFlows(plant, now, now.load).turbine / plant.rated.power;
    if (short > 1e-9) { lackFor += 1 / tps; lack = Math.max(lack, short); }
  });
  const limits = events.filter(({ kind }) => kind === 'rod-limit').map(({ at }) => at);
  return { kinds: events.map(({ kind, end = '' }) => kind + end).join(','), 夜に抜ききる秒: limits.find((at) => at <= BACK) ?? 0, 朝に抜ききる秒: limits.find((at) => at > BACK) ?? 0, 差の底: drop, '足りない 分': lackFor / 60, '足りない ポイント': lack * 100, 棒の底: bottom * 100, '12 時間の棒': state.rod * 100, '12 時間の差': state.water - goalOf(plant, state.load) };
}
for (let index = first; index <= last; index += 1) for (const boron of [null, 740]) {
  const changes = index < 0 ? [] : TWELVE.map(([path, low, high], bit) => [path, ((index * 511) >> bit) & 1 ? high : low]);
  const [{ kinds, ...coarse }, { kinds: same, ...fine }] = [measure(changes, boron, 10), measure(changes, boron, 200)];
  console.log(index < 0 ? '標準' : index * 511, boron ?? '薄めない', kinds === same ? '同じできごと' : `違うできごと ${kinds} / ${same}`, Object.keys(fine).map((key) => `${key} ${coarse[key].toFixed(3)} / ${fine[key].toFixed(3)}（${Math.abs(coarse[key] - fine[key]).toFixed(4)}）`).join('、'));
}
