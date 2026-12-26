// 係数 0 の「抜く 17%」と、圧力低の条件が無い場合
import { STANDARD, compile, run, heat } from './model.mjs';
const off = { ...STANDARD.controls, auto: false }, at = (set) => [{ at: 10, set }], zero = { doppler: 0, moderator: 0 };
for (const [name, def] of [['17%・係数 0', { ...zero, schedule: at({ rod: 0.17 }) }], ['17%・係数 0・自動なし', { ...zero, controls: off, schedule: at({ rod: 0.17 }) }], ['17%・ドップラーだけ 0', { doppler: 0, schedule: at({ rod: 0.17 }) }], ['17%・減速材だけ 0', { moderator: 0, schedule: at({ rod: 0.17 }) }], ['棒 50%・圧力低なし', { tripLow: 0, schedule: at({ rod: 0.5 }) }], ['10% から負荷 100%・圧力低なし', { tripLow: 0, start: 0.1, schedule: at({ load: 1 }) }], ['50% から負荷 100%・圧力低なし', { tripLow: 0, start: 0.5, schedule: at({ load: 1 }) }]]) {
  const e = compile({ ...STANDARD, ...def }); let mx = 0, when = 0; const r = run(e, 1800, (s) => { if (s.n > mx) { mx = s.n; when = s.tick / 200; } });
  console.log(`${name}: 最大 ${(mx * 100).toFixed(1)}%@${when.toFixed(1)} 終 ${(r.s.tick / 200).toFixed(1)} 秒 熱${(heat(e, r.s) * 100).toFixed(1)}% Tm${r.s.tm.toFixed(1)} P${r.s.p.toFixed(2)} | ${r.log.slice(0, 5).map(([a, b]) => `${a}@${b.toFixed(2)}`).join(' ')} … ${r.log.at(-1)?.join('@')}`);
}
