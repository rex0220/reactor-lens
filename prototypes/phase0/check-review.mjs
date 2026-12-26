// Codex の設計レビュー（0A・0B）の再現例。直した後の値で動かす（設計書 付録 B.1）
import { STANDARD as S, compile, run, initial, tick, heat, margin, saturation, reactivity } from './model.mjs';
const at = (set, t = 10) => [{ at: t, set }], off = { ...S.controls, auto: false };
console.log('--- 0A-01 弁の間隔 1e-5');
{ const e = compile({ ...S, reliefOpen: 15.5001, reliefClose: 15.50009, schedule: at({ load: 0.9 }) }); let k = 0; const r = run(e, 60, (s) => { if (s.p < s.pl && k < 3) { console.log(' p<pl', s.tick / 200, s.p.toFixed(6), s.pl.toFixed(6), s.valve); k++; } }); console.log(' できごと', r.log.length); }
console.log('--- 0A-02 崩壊熱なし・ポンプ停止の 10 分ごとの収支');
{ const e = compile({ ...S, decay: 0, schedule: at({ pump: false }) }); const { s } = run(e, 3610); for (let k = 0; k < 4; k++) { const b = { ...s }, sum = { fission: 0, decay: 0, turbine: 0, dump: 0 }; for (let i = 0; i < 120000; i++) tick(e, s, sum); const inn = sum.fission + sum.decay; console.log(' 出た熱', (inn * 1e6).toFixed(2), 'J 残り', ((inn - sum.turbine - sum.dump - e.cf * (s.tf - b.tf) - e.cm * (s.tm - b.tm) - e.cs * (s.ts - b.ts)) * 1e6).toFixed(3), 'J'); } }
console.log('--- 0A-03・0B-01 加圧器の端');
const vol = (e, s) => { const x = e.expansion * (s.tm - e.tm); return `水 ${(e.waterVolume + x).toFixed(3)} 蒸気 ${(e.steamVolume - x).toFixed(3)} m³ P ${s.p.toFixed(3)}`; };
for (const [n, d] of [['蒸気 0.8・膨張 1.2・係数 0・負荷 50%', { steamVolume: 17.12, expansion: 1.1232, doppler: 0, moderator: 0, controls: off, schedule: at({ load: 0.5 }, 1) }], ['蒸気は標準・膨張 1.2・係数 0・負荷 50%', { expansion: 1.1232, doppler: 0, moderator: 0, controls: off, schedule: at({ load: 0.5 }, 1) }], ['10% から負荷 100%', { start: 0.1, schedule: at({ load: 1 }) }]]) { const e = compile({ ...S, ...d }), r = run(e, 600); console.log(' ', n, r.log.at(-1)?.join('@'), vol(e, r.s)); }
console.log('--- 0B-02 12.1 MPa の沸点', saturation(12.1).toFixed(3));
console.log('--- 0B-03 核分裂の出力と熱出力');
for (const [n, d] of [['17%', {}], ['17%・係数 0', { doppler: 0, moderator: 0 }]]) { const e = compile({ ...S, ...d, schedule: at({ rod: 0.17 }) }); let a = 0, b = 0, sc = ''; run(e, 60, (s) => { a = Math.max(a, s.n); b = Math.max(b, heat(e, s)); if (s.reason && !sc) sc = `スクラムの刻み n ${(s.n * 100).toFixed(2)} 熱 ${(heat(e, s) * 100).toFixed(2)}`; }); console.log(' ', n, '核分裂', (a * 100).toFixed(2), '熱', (b * 100).toFixed(2), sc); }
console.log('--- 0B-13 反応度の符号と出力の向き');
{ const e = compile({ ...S, schedule: at({ rod: 0.17 }) }); let prev = 0; run(e, 40, (s) => { if (s.tick % 200 === 0) { const q = reactivity(e, s.rod, s.drop, s.tf, s.tm), z = (q.rods + q.doppler + q.moderator) * 1e5, h = heat(e, s) * 100, t = s.tick / 200; if ([12, 15, 16, 17, 20, 30, 40].includes(t)) console.log(' ', t, '合計', z.toFixed(2), 'pcm 熱', h.toFixed(3), h > prev ? '上がる' : '下がる'); prev = h; } }); }
console.log('--- 0RA-01・0RB-01 条件を越えたまま自動スクラムを入れ直し、その刻みで条件から外れる');
for (const [coast, t] of [[8.87, 1], [9.75, 1.1]]) {
  const e = compile({ ...S, coast, controls: { ...S.controls, auto: false } }), s = initial(e); s.controls.pump = false; for (let i = 0; i < Math.round(t * 200); i++) tick(e, s);
  const w = s.w; Object.assign(s.controls, { pump: true, speed: 1.1, auto: true }); const ev = tick(e, s); console.log('  流量', (w * 100).toFixed(4), '→', (s.w * 100).toFixed(4), ev.join('・') || 'できごと無し', s.reason);
}
console.log('--- 0RA-02 スクラムと同じ刻みで、棒が後から目標に着くはず');
{ const e = compile({ ...S, controls: { ...S.controls, pump: false, rod: 0.194055 } }), s = initial(e); let ev = []; while (!ev.includes('scram')) ev = tick(e, s); console.log('  スクラム', (s.tick / 200 - s.drop).toFixed(6), ev.join('・'), '棒の位置', (s.rod * 100).toFixed(5), '目標 19.40550'); }
