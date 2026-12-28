// 刻みの長さの誤差（TST-11、付録 F.4）。5 ミリ秒と 0.625 ミリ秒を、5 ミリ秒ごとのすべての時刻で、終わりまで比べる。温度は K。使い方: check-steps.mjs [何番目]
import { EXPERIMENTS, plantOf, run, set, partsOf } from './model.mjs';
import { thermalPower } from '../../src/engine/kinetics.ts';
const off = (c) => set({ autoScram: false, ...c });
const CASES = { ...EXPERIMENTS,
  '弁を閉める・スクラムなし': { change: {}, acts: [[1, off({ valve: 0 })]], end: 600 },
  '+100・棒を全部抜く・スクラムなし': { change: { void: 100 }, acts: [[1, off({ rod: 0 })]], end: 600 },
  '-150・流量を戻す': { change: { void: -150 }, acts: [[1, set({ flow: 0.6 })], [120, set({ flow: 1.02 })]], end: 600 },
  '調整へ戻す': { change: {}, acts: [[1, off({ valve: 0.9 })], [30, set({ valve: null })]], end: 600 },
  '即発臨界に届く（始め 10%、+100・0、棒を全部抜く）': { change: { void: 100, doppler: 0, start: 0.1 }, acts: [[1, off({ rod: 0 })]], end: 600 },
};
const only = process.argv[2] === undefined ? null : Number(process.argv[2]);
for (const [i, [id, { change, acts, end }]] of Object.entries(CASES).entries()) { if (only !== null && i !== only) continue;
  const take = (tps) => { const plant = plantOf(change, tps); const at = []; let top = -9; const r = run(plant, acts, end, 0.005, (s) => { const rho = partsOf(plant, s).total * 1e5; if (!s.scram) top = Math.max(top, rho); at.push([s.neutron, thermalPower(plant.kinetics, s.neutron, s.decay), s.fuel, s.void, s.pressure, s.boilingPressure, s.flow, s.valve]); }); return { at, r, top }; };
  const a = take(200), b = take(1600); const names = ['核分裂', '熱出力', '燃料K', '泡', '圧力', '沸く圧力', '流量', '弁']; const n = Math.min(a.at.length, b.at.length); const trip = a.r.events.find(([k]) => k.startsWith('scram'))?.[1] ?? Infinity;
  const worst = names.map((_, k) => { let m = [0, 0]; for (let j = 0; j < n; j++) { const d = Math.abs(a.at[j][k] - b.at[j][k]) / Math.abs(b.at[j][k] || 1); if (d > m[0]) m = [d, j / 200]; } return m; });
  const near = []; if (a.r.over === 'prompt') for (const back of [1000, 200, 40, 10, 2]) { const j = n - 1 - back; if (j > 0) near.push(`端の ${back * 5} ミリ秒前 ${((a.at[j][0] / b.at[j][0] - 1) * 100).toFixed(4)}%（出力 ${(b.at[j][0] * 100).toFixed(0)}%）`); }
  console.log(`${id}\n   ${worst.map(([d, t], k) => `${names[k]} ${(d * 100).toFixed(4)}%（${t}）`).join(' ')}\n   反応度の最大 ${a.top.toFixed(1)} 数 ${a.at.length}/${b.at.length} 終わり ${a.r.over}/${b.r.over} ${JSON.stringify(a.r.events.slice(0, 4))} ${JSON.stringify(b.r.events.slice(0, 4).map(([k, t]) => [k, +t.toFixed(4)]))}\n   ${near.join('、')}`);
}
