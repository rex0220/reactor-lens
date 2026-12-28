// 圧力の調整を止める実験: 絞る量と速さ（付録 F.2）
import { plantOf, run, set } from './model.mjs';
for (const valveRate of [0.01, 0.005, 0.0025]) for (const valve of [0.98, 0.97, 0.96, 0.95, 0.9]) {
  const plant = plantOf({ valveRate }); const at = []; let top = [0, 0], dip = null;
  const r = run(plant, [[10, set({ valve })]], 200, 0, (s) => { if (s.scram) return; if (s.neutron > top[0]) { top = [s.neutron, s.tick * plant.dt]; } if (s.tick % 1000 === 0) at.push((s.neutron * 100).toFixed(1)); });
  console.log(`速さ ${valveRate * 100}%/秒 弁 ${valve * 100}% 最大 ${(top[0] * 100).toFixed(1)}%（${(top[1] - 10).toFixed(1)} 秒後） 5 秒ごと ${at.join(' ')} ${r.events.map(([k, t]) => `${k} ${(t - 10).toFixed(1)} 秒後`)}`);
}
