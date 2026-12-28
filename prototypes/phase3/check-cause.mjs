// 泡の割合の変化を、水に伝わる熱・流量・圧力・前からの遅れの 4 つに分ける（UI-22、付録 F.7）
import { EXPERIMENTS, advance, heats, plantOf, set, startOf, voidAt } from './model.mjs';
/** 区間の中で、刻みごとに足し込む。どの部分も、泡の割合と同じ遅れで追いかける */
export function causes(plant, from, order = 'qwp') {
  const { v, dt } = plant; const ratio = (s) => heats(plant, s).core / plant.Q;
  let past = { q: ratio(from), w: from.flow, p: from.pressure };
  const goal = { power: 0, flow: 0, pressure: 0 }, wait = { power: 0, flow: 0, pressure: 0 };
  let late = from.void - voidAt(v, past.q / past.w, past.p); const start = late;
  const keep = Math.exp(-dt / v.lag), half = Math.exp(-dt / v.lag / 2);
  return { tick(s) {
    const now = { q: ratio(s), w: s.flow, p: s.pressure };
    const x = { ...past }, add = {}; for (const k of order) { const old = voidAt(v, x.q / x.w, x.p); x[k] = now[k]; add[{ q: 'power', w: 'flow', p: 'pressure' }[k]] = voidAt(v, x.q / x.w, x.p) - old; }
    const squeezed = -(v.collapse / 1e6) * s.void * (now.p - past.p);
    for (const k of Object.keys(goal)) { goal[k] += add[k]; wait[k] = wait[k] * keep + (add[k] - (k === 'pressure' ? squeezed : 0)) * half; } // 設計書 7.9 の式。α は、刻みの終わりの値
    late *= keep; past = now;
  }, end: () => ({ ...Object.fromEntries(Object.keys(goal).map((k) => [k, goal[k] - wait[k]])), late: late - start }) };
}
const show = (x) => (x * 100).toFixed(2).padStart(7);
for (const [id, marks] of [['bwr-flow-1', [10, 11, 20, 50, 60, 120, 600]], ['bwr-valve-1', [10, 11, 20, 30, 32.39, 33, 34, 40, 60]], ['bwr-void-1', [10, 11, 12, 18.84, 20, 60]]]) {
  const { change, acts } = EXPERIMENTS[id]; const plant = plantOf(change); let s = startOf(plant); let from = s, sum = causes(plant, s); const queue = acts.map(([t, f]) => [t * 200, f]);
  console.log(`\n${id}: 区間　変化　熱・流量・圧力・遅れ　合計との差`);
  for (const mark of marks) { while (s.tick < Math.round(mark * 200)) { while (queue[0]?.[0] <= s.tick) s = queue.shift()[1](s); s = advance(plant, s).state; sum.tick(s); }
    const e = sum.end(); const total = e.power + e.flow + e.pressure + e.late; console.log(`${(from.tick / 200).toFixed(1).padStart(6)}〜${(s.tick / 200).toFixed(1).padEnd(6)} ${show(s.void - from.void)}  ${show(e.power)} ${show(e.flow)} ${show(e.pressure)} ${show(e.late)}  ${((total - (s.void - from.void)) * 100).toExponential(1)}`); from = s; sum = causes(plant, s); }
}

// 4 つの合計と、泡の割合の差の食い違い。すべての刻みで調べる。それから、替える順で、内訳がどれだけ変わるか
let most = 0;
for (const [id, { change, acts, end }] of Object.entries(EXPERIMENTS)) { const plant = plantOf(change); let s = startOf(plant), gap = 0; const from = s, x = causes(plant, s); const queue = acts.map(([t, f]) => [t * 200, f]);
  while (s.tick < end * 200) { while (queue[0]?.[0] <= s.tick) s = queue.shift()[1](s); s = advance(plant, s).state; x.tick(s); const e = x.end(); gap = Math.max(gap, Math.abs(e.power + e.flow + e.pressure + e.late - (s.void - from.void))); } console.log(id, '合計との差の最大（ポイント）', (gap * 100).toFixed(8)); }
for (const id of ['bwr-flow-1', 'bwr-valve-1', 'bwr-void-1']) { const { change, acts } = EXPERIMENTS[id]; const plant = plantOf(change); let s = startOf(plant); const queue = acts.map(([t, f]) => [t * 200, f]); const sums = ['qwp', 'qpw', 'wqp', 'wpq', 'pqw', 'pwq'].map((o) => causes(plant, s, o));
  while (s.tick < 120000) { while (queue[0]?.[0] <= s.tick) s = queue.shift()[1](s); s = advance(plant, s).state; for (const x of sums) x.tick(s); if (s.tick % 200 === 0) { const all = sums.map((x) => x.end()); for (const k of ['power', 'flow', 'pressure']) most = Math.max(most, Math.max(...all.map((e) => e[k])) - Math.min(...all.map((e) => e[k]))); } } }
console.log('6 つの順での、内訳の差の最大（ポイント）', (most * 100).toExponential(1));
