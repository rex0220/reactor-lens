// スクラム中の棒の位置（設計書 5.7 の案）。入った反応度の割合から、同じ効き目の形で位置を逆算する。使い方: node --import ./hooks.mjs check-rods.mjs
import { rodShare, scramShare } from '../../src/engine/constants.ts';

const insertionOf = (share) => {
  let [low, high] = [0, 1];
  for (let i = 0; i < 40; i += 1) {
    const middle = (low + high) / 2;
    if (rodShare(middle) < share) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
};
let before = 0;
for (const t of [0, 0.2, 0.4, 0.6, 0.8, 1, 1.2, 1.4, 1.6, 1.8, 2, 2.2, 2.3]) {
  const at = insertionOf(scramShare(t));
  console.log(`${t.toFixed(1)} 秒: 反応度 ${(scramShare(t) * 100).toFixed(1)}% → 位置 ${(at * 100).toFixed(1)}%（+${((at - before) * 100).toFixed(1)}）`);
  before = at;
}
