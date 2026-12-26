// 区間ごとの収支の残り（PHY-07）。温度を ℃ で持つ場合と K で持つ場合。引数は 1 区間の秒数と、区間の数
import { STANDARD as S, compile, initial, tick, apply } from './model.mjs';
const [sec = 600, N = 24] = process.argv.slice(2).map(Number), SK = { ...S, zero: 273.15 }; for (const k of ['tin', 'tout', 'ts', 'tf', 'dumpFrom', 'noLoad', 'fuelLimit']) SK[k] += 273.15;
const at = (set) => [{ at: 10, set }], hot = { cf: 43.2, cm: 1500, cs: 1080 };
for (const [n, d] of [['定格', {}], ['抜く', { schedule: at({ rod: 0.17 }) }], ['ポンプ停止', { schedule: at({ pump: false }) }], ['崩壊熱なし・ポンプ停止', { decay: 0, schedule: at({ pump: false }) }], ['崩壊熱なし・負荷 0', { decay: 0, schedule: at({ load: 0 }) }], ['崩壊熱なし・負荷 0・熱容量 1.2 倍', { ...hot, decay: 0, schedule: at({ load: 0 }) }]]) {
  let line = n;
  for (const [unit, base] of [['℃', S], ['K', SK]]) { const e = compile({ ...base, ...d }), s = initial(e); let abs = 0, who = 0;
    for (let k = 0; k < N; k++) { const b = { ...s }, sum = { fission: 0, decay: 0, turbine: 0, dump: 0 }; for (let i = 0; i < sec * 200; i++) { apply(e, s); tick(e, s, sum); } const inn = sum.fission + sum.decay, left = Math.abs(inn - sum.turbine - sum.dump - e.cf * (s.tf - b.tf) - e.cm * (s.tm - b.tm) - e.cs * (s.ts - b.ts)) * 1e6; if (left > abs) { abs = left; who = inn * 1e6; } }
    line += ` | ${unit}: ${abs.toFixed(2)} J（出た熱 ${who.toExponential(1)} J）`; }
  console.log(line);
}
