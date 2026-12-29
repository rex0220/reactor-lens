// 分けて動かした check-robust・check-random の結果をまとめる。使い方: node sum.mjs ファイル…
import { readFileSync } from 'node:fs';
const all = process.argv.slice(2).map((file) => JSON.parse(readFileSync(file, 'utf8')));
const sum = {};
for (const one of all) for (const [name, value] of Object.entries(one)) {
  if (name === 'ends') { sum.ends ??= {}; for (const [key, count] of value) sum.ends[key] = (sum.ends[key] ?? 0) + count; }
  else if (Array.isArray(value)) sum[name] = sum[name] ? [Math.min(sum[name][0], value[0]), Math.max(sum[name][1], value[1])] : value;
  else if (value !== null) sum[name] = sum[name] === undefined ? value : ['runs', 'hours', 'bad', 'back', 'twice', 'over', 'skipped'].includes(name) ? sum[name] + value : name === 'low' ? Math.min(sum[name], value) : Math.max(sum[name], value);
}
for (const [name, value] of Object.entries(sum)) console.log(name, Array.isArray(value) ? value.map((x) => Number(x.toPrecision(5))).join('〜') : JSON.stringify(value));
