// check-robust.mjs の、分けて動かした結果を 1 つにまとめる。使い方: cat *.txt | node sum.mjs
import { readFileSync } from 'node:fs';
const all = {};
for (const text of readFileSync(0, 'utf8').trim().split('\n')) { const { name, seen, range } = JSON.parse(text); const a = (all[name] ??= { seen: {}, range: {} }); for (const [k, n] of Object.entries(seen)) a.seen[k] = (a.seen[k] ?? 0) + n; for (const [k, [l, h]] of Object.entries(range)) { const r = (a.range[k] ??= [Infinity, -Infinity]); r[0] = Math.min(r[0], l); r[1] = Math.max(r[1], h); } }
for (const [name, { seen, range }] of Object.entries(all)) { console.log(name, JSON.stringify(seen)); for (const [k, [l, h]] of Object.entries(range)) console.log(`   ${k}: ${l.toFixed(2)}〜${h.toFixed(2)}`); }
