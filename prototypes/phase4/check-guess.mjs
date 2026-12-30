// 臨界の見込みの誤差（設計書 8.9、付録 G.3・B.20 の 4RA-03）。いまの倍率どうしと、源と釣り合う量どうしの違い、温度の条件の違い
import { advanceTick, applyChange, build, goalOf, isSettled, rodShare, run } from './model.mjs';
const { plant, power, state } = build();
const line = (p1, m1, p2, m2) => p2 - ((p1 - p2) * (1 / m2)) / (1 / m1 - 1 / m2);
/** 棒を動かして、「落ち着いた」になった、最初の状態 */
function settle(from, rod) {
  let now = applyChange(from, { rod });
  while (now.tick < from.tick + 4000 * 200) {
    now = advanceTick(plant, now).state;
    if (now.rod === rod && isSettled(plant, now)) return now;
  }
  return null;
}
const start = run({ plant, state }, [], 10).state;
const pair = (p1, d) => {
  const a = settle(start, p1 / 100);
  const b = a && settle(a, (p1 + d) / 100);
  if (!b) return null;
  const [now, goal] = [(s) => s.neutron / power, (s) => goalOf(plant, s) / power].map((of) => ({ ratio: of(a) / of(b), at: line(p1, of(a), p1 + d, of(b)) }));
  return { p1, p2: p1 + d, now, goal };
};
for (const [p1, d] of [[52, 1.5], [54, 1.5]]) {
  const { p2, now, goal } = pair(p1, d);
  console.log(`${p1}% → ${p2}%（${now.ratio.toFixed(3)} 倍）  いまの倍率 ${now.at.toFixed(2)}%  釣り合う量 ${goal.at.toFixed(2)}%`);
}
const pairs = [46, 48, 50, 52, 54, 57, 60].flatMap((p1) => [-6, -4, -3, -2, -1.5, -1, 1, 1.5, 2, 3, 4, 6].filter((d) => p1 + d > 43).map((d) => pair(p1, d))).filter((it) => it && Math.max(it.now.ratio, 1 / it.now.ratio) >= 1.1);
const far = pairs.reduce((a, b) => (Math.abs(b.now.at - b.goal.at) > Math.abs(a.now.at - a.goal.at) ? b : a));
console.log(`${pairs.length} 組で、2 つの求め方の差の最大: ${far.p1}% → ${far.p2}%  ${far.now.at.toFixed(2)}% と ${far.goal.at.toFixed(2)}%`);
// 温度の分を、条件のぎりぎりまでずらす。式だけで求める
const rods = (p) => 4000 * (rodShare(0.426) - rodShare(p / 100));
for (const [name, limit] of [['いまの反応度の 1%', (_, r2) => 0.01 * Math.abs(r2)], ['2 点の差の 1%', (r1, r2) => 0.01 * Math.abs(r2 - r1)]]) {
  let most = [0];
  for (let p1 = 44; p1 <= 70; p1 += 0.5) for (let p2 = 44; p2 <= 60; p2 += 0.5) {
    const [r1, r2] = [rods(p1), rods(p2)];
    if (p1 === p2 || Math.max(r1 / r2, r2 / r1) < 1.1) continue;
    for (const sign of [1, -1]) {
      const move = Math.abs(line(p1, -1 / r1, p2, -1 / (r2 + sign * limit(r1, r2))) - line(p1, -1 / r1, p2, -1 / r2));
      if (move > most[0]) most = [move, p1, p2];
    }
  }
  console.log(`温度の条件を${name}にしたときの、見込みのずれの最大 ${most[0].toFixed(2)} ポイント（${most[1]}% → ${most[2]}%）`);
}
