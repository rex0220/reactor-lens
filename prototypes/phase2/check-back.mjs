// スクラムの後に臨界へ戻る場合と、ホウ素の大きな操作（TST-09、UI-15）。使い方: … check-back.mjs 番号
import { celsius, goal, HOUR, partsOf, plantOf, run, scram, set, slowOf } from './model.mjs';
const strong = (j) => { j.core.doppler = -5; j.core.moderator = -40; }, none = (j) => { j.core.doppler = 0; j.core.moderator = 0; };
const CASES = [
  ['谷の実験で、1 時間後に 1 ppm まで薄める', () => {}, 10, [[10, scram], [HOUR, goal(1)]], 40],
  ['800 ppm でスクラムし、すぐ 1 ppm へ薄める', () => {}, 800, [[10, scram], [20, goal(1)]], 40],
  ['同じ。係数を最大', strong, 800, [[10, scram], [20, goal(1)]], 40],
  ['同じ。係数を 0', none, 800, [[10, scram], [20, goal(1)]], 40],
  ['同じ。ポンプも止める', () => {}, 800, [[10, (s) => set({ pump: false })(scram(s))], [20, goal(1)]], 40],
  ['2,000 ppm でスクラムし、すぐ 1 ppm へ。係数を最大', strong, 2000, [[10, scram], [20, goal(1)]], 40],
  ['係数を最大にして、止めたまま', strong, 10, [[10, scram]], 100],
  ['運転中に 1 ppm へ薄める', () => {}, 800, [[10, goal(1)]], 40],
  ['同じ。自動スクラムを切る', () => {}, 800, [[1, set({ autoScram: false })], [10, goal(1)]], 40],
  ['同じ。係数 0・自動スクラムを切る', none, 800, [[1, set({ autoScram: false })], [10, goal(1)]], 40],
  ['運転中に 2,000 ppm へ濃くする', () => {}, 800, [[10, goal(2000)]], 40],
  ['同じ。係数を 0', none, 800, [[10, goal(2000)]], 40],
  ['同じ。負荷も 0 にする', () => {}, 800, [[10, goal(2000)], [600, set({ load: 0 })]], 40],
  ['濃くして止めてから、もとの 800 ppm へ戻す', () => {}, 800, [[10, goal(2000)], [4 * HOUR, goal(800)]], 40],
  ['負荷 90% の揺れを、794→790→794→800→806 で打ち消す', () => {}, 800, [[10, set({ load: 0.9 })], [HOUR, goal(794)], [2 * HOUR, goal(790)], [8 * HOUR, goal(794)], [12 * HOUR, goal(800)], [20 * HOUR, goal(806)]], 40],
  ['800 ppm から 1 ppm へ薄めて臨界に戻った後、14 時間後に 800 ppm へ濃くし直す', () => {}, 800, [[10, scram], [20, goal(1)], [14 * HOUR, goal(800)]], 18],
  ['谷の実験で、1 分後に 2,000 ppm まで濃くする', () => {}, 10, [[10, scram], [60, goal(2000)]], 40],
];
for (const at of process.argv.slice(2).map(Number)) {
  const [name, change, boron, acts, hours] = CASES[at];
  const plant = plantOf(change, 10), slow = slowOf(plant, boron), log = [];
  const top = { neutron: [0, 0], total: [-1e9, 0], low: [1e9, 0] }; let back = null, critical = null, span = [999, 0];
  const { state, events } = run(plant, slow, acts, hours * HOUR, 0.1, (s) => {
    const t = s.tick / 10, p = partsOf(plant, slow, s);
    if (t > 60 && s.neutron > top.neutron[0]) top.neutron = [s.neutron, t / HOUR];
    if (t > 60 && p.total > top.total[0]) top.total = [p.total, t / HOUR];
    if (p.total < top.low[0]) top.low = [p.total, t / HOUR];
    if (s.scram && t > 600 && critical === null && p.total >= 0) critical = t / HOUR;
    if (s.scram && t > 600 && back === null && s.neutron > 1e-3) back = t / HOUR;
    if (t >= HOUR) span = [Math.min(span[0], celsius(s.water)), Math.max(span[1], celsius(s.water))];
    if (t % (4 * HOUR) === 0) log.push(`${t / HOUR}h n${(s.neutron * 100).toPrecision(3)}% 水${celsius(s.water).toFixed(1)} B${s.boron.toFixed(0)} 計${p.total.toFixed(0)} 全抜${p.out.toFixed(0)}`);
  });
  const kinds = new Map(); for (const [k, t] of events) { const e = kinds.get(k) ?? [0, t]; kinds.set(k, [e[0] + 1, e[1]]); }
  console.log(`## ${name}\n  反応度 0 ${critical?.toFixed(2)}h、0.1% ${back?.toFixed(2)}h、最大の出力 ${(top.neutron[0] * 100).toFixed(2)}%@${top.neutron[1].toFixed(2)}h、最大の反応度 ${top.total[0].toFixed(1)}@${top.total[1].toFixed(2)}h、最小 ${top.low[0].toFixed(1)}@${top.low[1].toFixed(2)}h、1 h から後の水 ${span.map((x) => x.toFixed(1)).join('〜')}、終わり ${(state.tick / 10 / HOUR).toFixed(2)}h\n  ${[...kinds].map(([k, [c, t]]) => `${k}×${c}(初め ${(t / HOUR).toFixed(3)}h)`).join(' / ')}\n  ${log.join(' | ')}`);
}
