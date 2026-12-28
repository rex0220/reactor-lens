// 4 つの実験（付録 F.2）
import { EXPERIMENTS, line, plantOf, run, set, watch } from './model.mjs';
const fixed = (x, d = 2) => x.toFixed(d);
for (const [id, { change, acts, end }] of Object.entries(EXPERIMENTS)) {
  const plant = plantOf(change); const w = watch(plant);
  const r = run(plant, acts, end, 0, w.show);
  console.log(`\n## ${id}`); console.log(JSON.stringify(r.events));
  for (const [name, x] of Object.entries(w.seen)) console.log(`  ${name}: ${fixed(x.low, 4)}（${fixed(x.lowAt)}）〜 ${fixed(x.high, 4)}（${fixed(x.highAt)}）`);
  console.log(line(plant, r.state), '残り', r.residual.toFixed(2), 'J');
}
console.log('\n## 流量のくわしい動き'); { const plant = plantOf(); run(plant, EXPERIMENTS['bwr-flow-1'].acts, 90, 10, (s) => console.log(line(plant, s))); }
console.log('\n## 弁のくわしい動き'); { const plant = plantOf(); run(plant, EXPERIMENTS['bwr-valve-1'].acts, 40, 2, (s) => console.log(line(plant, s))); }
console.log('\n## 係数 +100'); { const plant = plantOf({ void: 100 }); run(plant, EXPERIMENTS['bwr-void-1'].acts, 24, 1, (s) => s.tick >= 2000 && console.log(line(plant, s))); }
console.log('\n## 係数ごとの行方（棒 15 → 14.5%）');
for (const c of [-150, -100, -50, 0, 10, 20, 30, 40, 50, 60, 80, 100]) { const plant = plantOf({ void: c }); const w = watch(plant); const r = run(plant, EXPERIMENTS['bwr-void-1'].acts, 600, 0, w.show); console.log(`  ${c}: 山 ${fixed(w.seen.neutron.high * 100, 1)}%（${fixed(w.seen.neutron.highAt, 1)} 秒） 終わり ${fixed(r.state.neutron * 100, 1)}% 開き ${fixed(r.state.valve * 100, 1)}% ${JSON.stringify(r.events)}`); }
console.log('\n## 自動スクラムなしの +100'); { const plant = plantOf({ void: 100 }); const w = watch(plant); const r = run(plant, [[0, set({ autoScram: false })], ...EXPERIMENTS['bwr-void-1'].acts], 600, 0, w.show); console.log(JSON.stringify(w.seen.neutron), JSON.stringify(r.events), line(plant, r.state)); }
console.log('\n## 流量 60% から 1%/秒で 100% に戻す'); { const plant = plantOf(); const w = watch(plant); const r = run(plant, [...EXPERIMENTS['bwr-flow-1'].acts, [300, set({ flow: 1 })]], 600, 0, (s) => s.tick > 60000 && w.show(s)); console.log(JSON.stringify(w.seen.neutron), JSON.stringify(r.events)); }
console.log('\n## 棒を全部抜く'); { const plant = plantOf(); const w = watch(plant); const r = run(plant, [[10, set({ rod: 0 })]], 600, 0, w.show); console.log(JSON.stringify(w.seen.neutron), JSON.stringify(r.events), line(plant, r.state)); }
console.log('\n## 棒を 20% まで入れる'); { const plant = plantOf(); const w = watch(plant); const r = run(plant, [[10, set({ rod: 0.2 })]], 600, 0, w.show); console.log(JSON.stringify(w.seen.neutron), JSON.stringify(r.events), line(plant, r.state)); }
console.log('\n## 手動スクラム、2 時間'); { const plant = plantOf(); const r = run(plant, [[10, (s) => ({ ...s, scram: { reason: 'manual', tick: s.tick } })]], 7200, 900, (s) => console.log(line(plant, s))); }
