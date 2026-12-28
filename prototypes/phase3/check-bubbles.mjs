// 系統図の泡の面積（7.8、付録 F.9）。書くときの桁の座標で、丸の合計・重なり・はみ出し・制御棒に隠れない面積を調べる
import { CORE, bubblesFor } from './figure.mjs';
const RODS = [-32, -16, 0, 16, 32], M = 800; const area = CORE.width * CORE.height;
for (const [share, rod] of [[0, 0.15], [0.001, 1], [0.0083, 1], [0.055, 1], [0.3545, 0.15], [0.3787, 0.15], [0.53, 0.15], [0.75, 0.15], [0.7697, 0.15], [0.7699, 0.15], [0.77, 0.15], [0.9, 0.15]]) {
  const all = bubblesFor(share).map(({ x, y, r }) => ({ x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), r: Number(r.toFixed(3)) }));
  let over = 0, out = 0, deep = 0, far = 0; all.forEach((a, i) => { const past = Math.max(CORE.left - (a.x - a.r), a.x + a.r - CORE.left - CORE.width, CORE.top - (a.y - a.r), a.y + a.r - CORE.top - CORE.height); if (past > 0.011) out += 1; far = Math.max(far, past); for (const b of all.slice(0, i)) { const d = a.r + b.r - Math.hypot(a.x - b.x, a.y - b.y); if (d > 0.011) over += 1; deep = Math.max(deep, d); } });
  let seen = 0; for (let i = 0; i < M; i += 1) for (let j = 0; j < M; j += 1) { const [x, y] = [CORE.left + ((i + 0.5) * CORE.width) / M, CORE.top + ((j + 0.5) * CORE.height) / M]; if (all.some((c) => (c.x - x) ** 2 + (c.y - y) ** 2 < c.r * c.r) && !RODS.some((d) => Math.abs(x - CORE.left - CORE.width / 2 - d) < 3 && y > CORE.top + CORE.height * (1 - rod))) seen += 1; }
  console.log(`泡 ${(share * 100).toFixed(2)}%、棒 ${rod * 100}%: 丸の面積の合計 ${((all.reduce((m, c) => m + Math.PI * c.r ** 2, 0) / area) * 100).toFixed(2)}%、重なり ${over}、はみ出し ${out}、棒に隠れない分 ${((seen / M / M) * 100).toFixed(2)}%、半径 ${Math.min(...all.map((c) => c.r)).toFixed(2)}〜${Math.max(...all.map((c) => c.r)).toFixed(2)}`);
}
