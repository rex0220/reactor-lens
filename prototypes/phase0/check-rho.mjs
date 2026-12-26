// 反応度がいちばん大きくなる操作を狙って探す（TST-02 の「即発臨界に届かない」）。引数は減速材の係数 pcm/K
import { STANDARD, compile, run, reactivity } from './model.mjs';
const mod = +process.argv[2]; let best = { rho: -1 }, count = 0;
for (const start of [0.1, 0.3, 1]) for (const doppler of [0, -2.5e-5]) for (const decay of [0, 1]) for (const load of [0.5, 1.1]) for (const first of [0.2, 0.3, 0.5]) for (const pull of [0, 10, 20, 30, 45, 60, 90, 120, 180, 300]) for (const drive of [1, 0.5]) {
  // 負荷を上げて 1 次系を冷やし、（first まで入れておいた）棒を、pull 秒後に全部抜き始める
  const e = compile({ ...STANDARD, start, doppler, decay, moderator: mod * 1e-5, controls: { ...STANDARD.controls, auto: false }, schedule: [{ at: 1, set: { load, rod: first, speed: drive } }, { at: 1 + pull, set: { rod: 0 } }] }, 100);
  let top = -1, when = 0, mx = 0; const r = run(e, 500, (s) => { if (s.n > mx) mx = s.n; if (s.tick % 10 === 0) { const q = reactivity(e, s.rod, s.drop, s.tf, s.tm), z = q.rods + q.doppler + q.moderator; if (z > top) { top = z; when = s.tick / 100; } } });
  count++; if (top > best.rho) best = { rho: top, when, mx, start, doppler, decay, load, first, pull, drive, end: r.log.find((x) => x[0].startsWith('limit'))?.join('@') };
}
console.log(`減速材 ${mod}: ${count} 通り、最大 ${(best.rho * 1e5).toFixed(0)} pcm`, JSON.stringify(best));
