// 決めた形のわけを確かめる（AD-40・AD-43・AD-45）。泡の式の 2 つの項、1 つにまとめた逃がし弁、始めのずれ
import { advance, plantOf, run, set, startOf } from './model.mjs';
import { test } from './check-test.mjs';
console.log('--- 形'); console.log('つぶれる項なし', test({ collapse: 0 }));
for (const lag of [0.05, 0.2, 0.7]) console.log('遅れ', lag, test({ lag }));
for (const [name, change, acts] of [['係数 -100・棒 14.5%', {}, [[10, set({ rod: 0.145 })]]], ['係数 +100・棒 14.5%', { void: 100 }, [[10, set({ rod: 0.145 })]]]]) for (const lag of [0.05, 0.7]) { let top = 0; const r = run(plantOf({ ...change, lag }), acts, 60, 0, (s) => { if (!s.scram) top = Math.max(top, s.neutron); }); console.log(name, '遅れ', lag, '最大', (top * 100).toFixed(1), JSON.stringify(r.events)); }
// 始めの泡の割合だけを、わずかにずらす
for (const off of [1e-8, 1e-12, 1e-15]) for (const v of [100, -100]) { const plant = plantOf({ void: v }); let s = startOf(plant); s = { ...s, void: s.void * (1 - off) }; let at = null; while (s.tick < 120000 && at === null) { const n = advance(plant, s); s = n.state; if (Math.abs(s.neutron - 1) > 0.001) at = s.tick / 200; } console.log('係数', v, '始めの泡のずれ（割合）', off, '出力が 0.1% 動いた時刻', at); }
