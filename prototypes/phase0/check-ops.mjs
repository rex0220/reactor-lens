// ふつうの操作の結末
import { STANDARD, compile, run, heat, margin, initial } from './model.mjs';
const at = (set) => [{ at: 10, set }];
for (const [name, def, sec] of [['棒 20→25%', { schedule: at({ rod: 0.25 }) }], ['棒 20→30%', { schedule: at({ rod: 0.3 }) }], ['棒 20→50%', { schedule: at({ rod: 0.5 }) }], ['棒 20→100%', { schedule: at({ rod: 1 }) }], ['流量 95%', { schedule: at({ speed: 0.95 }) }], ['流量 80%', { schedule: at({ speed: 0.8 }) }], ['負荷 110%', { schedule: at({ load: 1.1 }) }], ['50% から負荷 100%', { start: 0.5, schedule: at({ load: 1 }) }], ['10% から負荷 100%', { start: 0.1, schedule: at({ load: 1 }) }], ['50% から棒を全部抜く', { start: 0.5, schedule: at({ rod: 0 }) }]]) {
  const e = compile({ ...STANDARD, ...def }); let mx = 0, lo = 99, hi = 0, mm = 99; const r = run(e, 1800, (s) => { mx = Math.max(mx, s.n); lo = Math.min(lo, s.p); hi = Math.max(hi, s.p); if (s.tick % 20 === 0) mm = Math.min(mm, margin(e, s)); });
  console.log(`${name}: 最大n ${(mx * 100).toFixed(1)}% P ${lo.toFixed(2)}〜${hi.toFixed(2)} 余裕 ${mm.toFixed(1)} 終 熱${(heat(e, r.s) * 100).toFixed(1)}% Tm${r.s.tm.toFixed(1)} P${r.s.p.toFixed(2)} | ${r.log.slice(0, 6).map(([a, b]) => `${a}@${b.toFixed(2)}`).join(' ')} 計${r.log.length}`);
}
for (const start of [1, 0.5, 0.1]) { const e = compile({ ...STANDARD, start }), s = initial(e); s.drop = 0; s.reason = 'manual'; let lo = 99; const r = run(e, 3600, (x) => { lo = Math.min(lo, x.p); }, s); console.log(`${start * 100}% で手動スクラム: P の最小 ${lo.toFixed(2)} 1 時間後 熱${(heat(e, r.s) * 100).toFixed(2)}% Tm${r.s.tm.toFixed(1)} P${r.s.p.toFixed(2)}`, JSON.stringify(r.log)); }
