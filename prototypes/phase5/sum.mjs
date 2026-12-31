// check-robust.mjs の出力を、1 つにまとめる。使い方: node sum.mjs ファイル…
import { readFileSync } from 'node:fs';
const [seen, tally] = [{}, {}];
for (const file of process.argv.slice(2)) for (const line of readFileSync(file, 'utf8').split('\n')) if (line.startsWith('{')) {
  const one = JSON.parse(line);
  for (const [k, [a, b]] of Object.entries(one.seen)) seen[k] = seen[k] ? [Math.min(seen[k][0], a), Math.max(seen[k][1], b)] : [a, b];
  for (const [k, n] of Object.entries(one.tally)) tally[k] = (tally[k] ?? 0) + n;
}
console.log(Object.entries(seen).map(([k, [a, b]]) => `${k} ${a.toFixed(3)}〜${b.toFixed(3)}`).join('\n')); console.log(tally);
