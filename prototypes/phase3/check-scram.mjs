// スクラムの効き目と、止まり続けること（PHY-23、付録 F.5）。使い方: check-scram.mjs [何番目]。無しなら、上の端の一覧だけ
import { boilingPoint, rodShare } from '../../src/engine/constants.ts';
import { cornerOf } from './check-robust.mjs';
import { partsOf, plantOf, run, scram, set } from './model.mjs';
/** 定義の検査に使う値（pcm）。棒は全部、泡は全部つぶれ（係数が正なら、泡の分は 0）、燃料は 6.0 MPa の沸点。係数が 0 以下なら、スクラムの後の反応度の上の端。正なら、上の端ではない（3RA-01） */
export const boundOf = (p) => 1e5 * (p.rodWorth * (rodShare(p.start.rod) - rodShare(1)) + Math.max(p.voidWorth * -p.start.void, 0) + p.doppler * (boilingPoint(6e6) - p.start.fuel));
const HARD = { void: -150, doppler: -5 }, EDGE = { ...HARD, fuel: 782.8, slip: 1.064, decay: false };
const CASES = [];
for (const rodWorth of [6000, 8000, 10000]) for (const change of [{}, HARD, { ...HARD, decay: false }]) CASES.push({ rodWorth, ...change });
CASES.push({ ...HARD, start: 0.1 }, { void: 100, doppler: -5 }, { rodWorth: 8000, ...EDGE }, EDGE, { ...cornerOf(0b1101), decay: false });
const FLOWS = { '流量はそのまま': [], '60% に下げ、700 秒後に 102%': [[5, set({ flow: 0.6 })], [705, set({ flow: 1.02 })]] };
const [, , only, part = '0'] = process.argv;
if (only === 'positive') {
  // 正の係数で、出力や流量を動かしてからスクラムする。検査の値を、どれだけ上回るか（3RA-01）。8 つに分けて動かす: check-scram.mjs positive 0〜7
  const BEFORE = { 'そのまま': [], '棒を全部抜く': [[1, set({ rod: 0 })]], '流量 60%': [[1, set({ flow: 0.6 })]], '流量 60%、41 秒後に棒を全部抜く': [[1, set({ flow: 0.6 })], [42, set({ rod: 0 })]], '弁 110%': [[1, set({ valve: 1.1 })]], '棒を 60 秒抜いてから手動': [[1, set({ rod: 0, autoScram: false })], [61, scram]] };
  const SHAPES = [{}, { fuel: 782.8, slip: 1.064 }, { fuel: 617.2, slip: 1.596 }]; const all = [];
  for (const v of [25, 50, 100]) for (const doppler of [0, -1.8, -5]) for (const start of [0.1, 0.25, 0.5, 1]) for (const shape of SHAPES) for (const how of Object.keys(BEFORE)) all.push({ change: { void: v, doppler, start, rodWorth: 8000, ...shape }, how });
  let n = 0, none = 0, over = { by: -1e9 }, top = { rho: -1e9 };
  for (const [i, { change, how }] of all.entries()) { if (i % 8 !== Number(part)) continue; const plant = plantOf(change), bound = boundOf(plant); if (bound > -500) continue; n += 1; let max = -1e9, bubbles = 0;
    run(plant, [...BEFORE[how], [120, scram]], 520, 0, (s) => { if (!s.scram || s.tick < s.scram.tick + 1000) return; const rho = partsOf(plant, s).total * 1e5; if (rho > max) [max, bubbles] = [rho, s.void]; });
    if (max === -1e9) { none += 1; continue; } if (max - bound > over.by) over = { by: max - bound, max, bound, bubbles, start: plant.start.void, change, how }; if (max > top.rho) top = { rho: max, bound, change, how }; }
  console.log(part, '場合', n, 'スクラムの 5 秒後より前に範囲の端へ届いたもの', none, '検査の値を上回る量の最大', JSON.stringify(over), '反応度の最大', JSON.stringify(top));
} else if (only !== undefined && process.argv[1].endsWith('check-scram.mjs')) {
  const change = CASES[Number(only)];
  for (const [how, more] of Object.entries(FLOWS)) {
    const plant = plantOf(change); let top = -1e9, at = 0, low = 99, last = null, min = 9;
    run(plant, [[5, scram], ...more], 7205, 0, (s) => { last = s; if (!s.scram) return; low = Math.min(low, s.pressure / 1e6); if (s.tick < s.scram.tick + 1000) return; const t = partsOf(plant, s).total * 1e5; if (t > top) [top, at] = [t, (s.tick - s.scram.tick) / 200]; min = Math.min(min, s.void); });
    console.log(JSON.stringify(change), how, `反応度の最大 ${top.toFixed(0)} pcm（${at.toFixed(0)} 秒後）上の端 ${boundOf(plant).toFixed(0)} 2 時間後の核分裂 ${last.neutron.toExponential(1)} 圧力の最低 ${low.toFixed(3)} 泡の最小 ${(min * 100).toFixed(2)}%`);
  }
} else if (process.argv[1].endsWith('check-scram.mjs')) {
  let n = 0, refused = 0, back = 0, corner = -1e9; const LIMIT = -500;
  for (const rodWorth of [8000, 9000, 10000, 11000, 12000]) for (const v of [-150, -125, -100, -50, 0, 50, 100]) for (const doppler of [-5, -4, -3, -1.8, 0]) for (const fuel of [617.2, 660, 700, 740, 782.8]) for (const slip of [1.064, 1.2, 1.33, 1.596]) for (const start of [1, 0.1]) { const b = boundOf(plantOf({ rodWorth, void: v, doppler, fuel, slip, start })); n += 1; if (b > LIMIT) refused += 1; if (b >= 0) back += 1; }
  for (let mask = 0; mask < 4096; mask += 1) corner = Math.max(corner, boundOf(plantOf(cornerOf(mask))));
  console.log(`定義の範囲の ${n} 通り: ${LIMIT} pcm より大きいもの ${refused}、0 以上 ${back}。±20% の 4,096 通りの最大 ${corner.toFixed(0)}`);
  for (const c of CASES) console.log(JSON.stringify(c), boundOf(plantOf(c)).toFixed(0));
  console.log('場合の数', CASES.length);
}
