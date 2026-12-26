// 見本の候補と、負荷の下げ幅
import { STANDARD, compile, run, initial, heat, margin } from './model.mjs';
const pc = (x) => (x * 100).toFixed(1);
export const at = (set) => [{ at: 10, set }];
function show(name, def, seconds, marks = []) {
  const e = compile({ ...STANDARD, ...def }); let mx = 0, mt = 0, mp = 0, mm = 99, k = 0, line = '';
  const r = run(e, seconds, (s) => { if (s.n > mx) { mx = s.n; mt = s.tick / 200; } mp = Math.max(mp, s.p); mm = Math.min(mm, margin(e, s)); if (k < marks.length && s.tick >= marks[k] * 200) { line += `\n   ${marks[k]}s 熱${pc(heat(e, s))}% n${pc(s.n)}% Tf${s.tf.toFixed(0)} Tm${s.tm.toFixed(1)} Ts${s.ts.toFixed(1)} P${s.p.toFixed(2)} 流${pc(s.w)}% 余裕${margin(e, s).toFixed(1)}`; k++; } });
  console.log(`${name}: 最大n ${pc(mx)}%@${mt.toFixed(1)} 最大P ${mp.toFixed(2)} 余裕の最小 ${mm.toFixed(1)} 終 熱${pc(heat(e, r.s))}% Tf${r.s.tf.toFixed(0)} Tm${r.s.tm.toFixed(1)} P${r.s.p.toFixed(2)} | ${r.log.slice(0, 7).map(([a, b]) => `${a}@${b.toFixed(2)}`).join(' ')}${r.log.length > 7 ? ` …計${r.log.length}` : ''}${line}`);
}
const which = process.argv[2] ?? 'main';
if (which === 'main') {
  show('定格', {}, 600);
  show('抜く 20→15%', { schedule: at({ rod: 0.15 }) }, 1200, [20, 30, 60, 120, 300, 600]);
  show('抜く 20→15%、係数 0', { schedule: at({ rod: 0.15 }), doppler: 0, moderator: 0 }, 120);
  show('抜く、係数 0、自動スクラムなし', { schedule: at({ rod: 0.15 }), doppler: 0, moderator: 0, controls: { ...STANDARD.controls, auto: false } }, 300);
  show('全部抜く', { schedule: at({ rod: 0 }) }, 300);
  show('ポンプ停止', { schedule: at({ pump: false }) }, 3610, [12, 15, 20, 30, 70, 310, 610, 3610]);
  show('ポンプ停止、崩壊熱なし', { schedule: at({ pump: false }), decay: 0 }, 3610, [70, 610]);
  show('ポンプ停止、自動スクラムなし', { schedule: at({ pump: false }), controls: { ...STANDARD.controls, auto: false } }, 600);
} else for (const l of [0.9, 0.8, 0.7, 0.6, 0.5, 0.3, 0.1, 0]) show(`負荷 ${l * 100}%`, { schedule: at({ load: l }) }, 900, l === 0.7 ? [15, 20, 30, 60, 120, 300, 900] : []);
