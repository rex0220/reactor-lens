// 操作の欄の、段ごとの部品と幅（check-fit.mjs と同じ字を差し込んだとき）。使い捨て
import { launch } from '../phase1/chrome.mjs';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('./check-fit.mjs', import.meta.url), 'utf8');
const WORDS = eval(`(${source.match(/const WORDS = (\{[\s\S]*?\n\});/)[1]})`);
const probe = source.match(/window\.put = [\s\S]*?\n\};\nconst wait/)[0].replace('\nconst wait', '');
const [sizes, langs, sample] = [process.argv[2].split(',').map((s) => s.split('x').map(Number)), (process.argv[3] ?? 'ja,en').split(','), process.argv[4] ?? 'xenon-day-1'];
const page = await launch(); await page.size(1280, 800); await page.open(`${process.env.ADDRESS}#v=1&e=${sample}&fig=wave`);
await page.run(`window.words = ${JSON.stringify(WORDS)}; ${probe}`);
for (const [w, h] of sizes) for (const lang of langs) {
  await page.size(w, h); await page.run(`document.querySelector('button[lang=${lang}]').click()`); await page.run('new Promise((ok) => setTimeout(ok, 80))');
  console.log(w, h, lang, await page.run(`(async () => { const wait = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    const list = () => { const c = document.querySelector('.controls'); const flat = [...c.children].flatMap((e) => getComputedStyle(e).display === 'contents' ? [...e.children] : [e]); const rows = new Map(); for (const e of flat) { const r = e.getBoundingClientRect(); if (r.width === 0) continue; const k = Math.round((r.top + r.height / 2) / 10); rows.set(k, [...(rows.get(k) ?? []), (e.textContent.slice(0, 14) || e.getAttribute('aria-label')) + ':' + Math.round(r.width)]); } return '\\n  幅 ' + (c.clientWidth - 20) + '\\n  ' + [...rows.values()].map((r) => r.join(' | ')).join('\\n  '); };
    const before = list(); const back = put('${lang}'); await wait(); await wait(); const after = list(); back(); return before + '\\n  →' + after; })()`));
}
await page.close();
