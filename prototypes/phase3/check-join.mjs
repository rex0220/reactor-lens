// 泡の変化の内訳（UI-22）を、続いた区間で、計算し直さずに 1 つにできるか。まだ出ていない分を持ち越す（設計書 7.9、付録 F.7）
import { EXPERIMENTS, advance, heats, plantOf, startOf, voidAt } from './model.mjs';
const KEYS = ['power', 'flow', 'pressure'];
export function digest(plant, from) {
  const { v, dt } = plant; const seen = (s) => ({ q: heats(plant, s).core / plant.Q, w: s.flow, p: s.pressure }); const goalOf = (q, w, p) => voidAt(v, q / w, p);
  let past = seen(from), ticks = 0; const goal = { power: 0, flow: 0, pressure: 0 }, wait = { power: 0, flow: 0, pressure: 0 }, squeezed = { v: 0 };
  const late = from.void - goalOf(past.q, past.w, past.p); const keep = Math.exp(-dt / v.lag), half = Math.exp(-dt / v.lag / 2); let carry = 0;
  return { tick(s) { const now = seen(s); const a = goalOf(past.q, past.w, past.p), b = goalOf(now.q, past.w, past.p), c = goalOf(now.q, now.w, past.p), d = goalOf(now.q, now.w, now.p);
    const add = { power: b - a, flow: c - b, pressure: d - c }; const push = -(v.collapse / 1e6) * s.void * (now.p - past.p);
    // `goal` は釣り合いの値の動き、`wait` はそのうちまだ泡に出ていない分。つぶれた分は、すぐに出て、同じ速さで戻る
    for (const k of KEYS) { goal[k] += add[k]; wait[k] = wait[k] * keep + (add[k] - (k === 'pressure' ? push : 0)) * half; }
    past = now; ticks += 1; }, end: () => ({ goal: { ...goal }, wait: { ...wait }, late, keep: Math.exp((-ticks * dt) / v.lag) }) };
}
export const partsIn = (d) => ({ ...Object.fromEntries(KEYS.map((k) => [k, d.goal[k] - d.wait[k]])), late: d.late * (d.keep - 1) });
/** 前の区間で出ていなかった分は、後の区間で `keep` 倍に減る。減った分は、もとのわけに入る */
export const join = (a, b) => ({ goal: Object.fromEntries(KEYS.map((k) => [k, a.goal[k] + b.goal[k]])), wait: Object.fromEntries(KEYS.map((k) => [k, a.wait[k] * b.keep + b.wait[k]])), late: a.late, keep: a.keep * b.keep });
let worst = 0, off = 0; const show = (x) => (x * 100).toFixed(3).padStart(8);
for (const [id, marks] of [['bwr-flow-1', [10, 11, 12, 20, 50, 60, 120, 600]], ['bwr-valve-1', [10, 11, 20, 30, 32, 33, 34, 40, 60]], ['bwr-void-1', [10, 11, 12, 18, 20, 60]]]) {
  const { change, acts } = EXPERIMENTS[id]; const plant = plantOf(change); const queue = acts.map(([t, f]) => [t * 200, f]); let s = startOf(plant); const from = s, whole = digest(plant, s); let joined = null, part = digest(plant, s);
  for (const mark of marks) { while (s.tick < mark * 200) { while (queue[0]?.[0] <= s.tick) s = queue.shift()[1](s); s = advance(plant, s).state; whole.tick(s); part.tick(s); }
    joined = joined ? join(joined, part.end()) : part.end(); part = digest(plant, s); const x = partsIn(whole.end()), y = partsIn(joined);
    const sum = Object.values(x).reduce((m, n) => m + n, 0); off = Math.max(off, Math.abs(sum - (s.void - from.void)) * 100); for (const k of Object.keys(x)) worst = Math.max(worst, Math.abs(x[k] - y[k]) * 100); console.log(id, mark, '変化', show(s.void - from.void), ...Object.values(x).map(show)); }
}
console.log('まとめた値との差の最大（ポイント）', worst.toExponential(1), '合計との差の最大', off.toExponential(1));
