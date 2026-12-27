// check-robust.mjs の結果の幅を書く。使い方: node sum.mjs ファイル…
import { readFileSync } from 'node:fs';
const all = process.argv.slice(2).flatMap((f) => JSON.parse(readFileSync(f, 'utf8')));
const span = (list) => list.length ? `${Math.min(...list).toFixed(3)}〜${Math.max(...list).toFixed(3)}` : '-';
const at = (kind) => all.flatMap(({ events }) => events.filter(([k]) => k === kind).slice(0, 1).map(([, t]) => t / 3600));
console.log(`${all.length} 通り、終わりまで ${all.filter((o) => o.done).length}、できごとの並び ${[...new Set(all.map(({ events }) => events.map(([k]) => k).join('・') || 'なし'))].join(' | ')}`);
console.log(`0 を下回る ${span(at('lost'))} h、戻る ${span(at('regained'))} h、着く ${span(at('boron-arrived'))} h、全抜きの最小 ${span(all.map((o) => o.low))}`);
console.log(`30 分までの最大 ${span(all.map((o) => o.peak))}、その後の最小 ${span(all.map((o) => o.dip))}、下がり ${span(all.map((o) => o.peak - o.dip))}、上がり ${span(all.map((o) => o.last - o.dip))}、終わり ${span(all.map((o) => o.last))}、出力の最大 ${span(all.map((o) => o.highest * 100))}%、終わり ${span(all.map((o) => o.neutron * 100))}%`);
