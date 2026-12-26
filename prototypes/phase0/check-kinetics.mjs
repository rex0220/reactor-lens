// 温度の効果と熱を切った動特性を、逆時間方程式（inhour）の解と比べる（PHY-02）
import { STANDARD, compile, initial, tick, LAMBDA, SHARE } from './model.mjs';
const inhour = (rho) => { // ρ = ωΛ + ω Σ β_i/(ω+λ_i)
  const f = (w) => w * STANDARD.gen + w * SHARE.reduce((a, b, i) => a + (b * STANDARD.beta) / (w + LAMBDA[i]), 0) - rho;
  let lo = rho > 0 ? 0 : -LAMBDA[0] + 1e-12, hi = rho > 0 ? 1e4 : 0; for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (f(m) > 0) hi = m; else lo = m; } return (lo + hi) / 2; };
for (const pcm of [20, 50, 100, 195, -100, -1000]) {
  // 制御棒の位置で反応度を一定にする
  const e = compile({ ...STANDARD, doppler: 0, moderator: 0, scramWorth: 0, worth: 1, rod0: 0 }); // 使わない効き目
  const s = initial(e); s.controls.auto = false; const c0 = -pcm * 1e-5; let x = 0; if (c0 > 0) { let a = 0, b = 1; for (let i = 0; i < 100; i++) { const m = (a + b) / 2; if (m - Math.sin(2 * Math.PI * m) / (2 * Math.PI) < c0) a = m; else b = m; } x = a; s.rod = x; s.controls.rod = x; } else { e.worth = -1; let a = 0, b = 1; for (let i = 0; i < 100; i++) { const m = (a + b) / 2; if (m - Math.sin(2 * Math.PI * m) / (2 * Math.PI) < -c0) a = m; else b = m; } s.rod = a; s.controls.rod = a; }
  const T = pcm > 100 ? 100 : 700; let n0 = 0; for (let i = 0; i < T * e.tps; i++) { if (i === (T - 10) * e.tps) n0 = s.n; s.w = 1; if (tick(e, s) === null) break; }
  const got = Math.log(s.n / n0) / 10; console.log(`${pcm} pcm: 増え方 ${got.toFixed(6)} /s 理論 ${inhour(pcm * 1e-5).toFixed(6)} /s ずれ ${((got / inhour(pcm * 1e-5) - 1) * 100).toFixed(4)}%`);
}
