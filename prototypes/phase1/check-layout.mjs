// 並びの見本を、窓 38 通りで調べる（付録 D.2）。使い方: node check-layout.mjs [何組目] [組の数]。6 組に分けて並べると早い
import { launch } from './chrome.mjs';
const SIZES = [[1920,1080],[1680,1050],[1440,900],[1366,768],[1366,650],[1280,800],[1280,720],[1280,600],[1200,600],[1199,680],[1180,820],[1024,768],[1024,680],[900,700],[820,1180],[768,1024],[768,680],[767,544],[767,543],[844,390],[740,360],[667,375],[640,360],[568,320],[480,544],[480,543],[480,320],[479,544],[430,932],[390,844],[390,667],[390,544],[360,740],[320,568],[320,544],[390,500],[360,480],[320,480]];
const part = Number(process.argv[2] ?? 0), parts = Number(process.argv[3] ?? 1);
const probe = `(async () => {
  const out = {}; let count = 0; const heights = {};
  const add = (what, where) => { (out[what] ??= []).push(where); };
  const promised = innerWidth >= 1200 ? innerHeight >= 600 : innerWidth >= 768 && innerHeight >= 680;
  const box = (e) => e.getBoundingClientRect();
  const hit = (a, b, m = 1) => a.left < b.right - m && b.left < a.right - m && a.top < b.bottom - m && b.top < a.bottom - m;
  for (const many of [false, true]) for (const lang of ['ja', 'en']) for (const scene of Object.keys(DATA)) for (const [fig, wave] of [['plant','power'],['reactivity','heat'],['wave','power'],['wave','heat']]) for (const tab of ['values','rebuild','compare','log']) {
    if (many && (tab !== 'values' || scene !== 'rod')) continue;
    many ? q.set('many', '1') : q.delete('many');
    L = lang; S = scene; F = fig; G = wave; T = tab; draw(); count += 1;
    const at = [lang, scene, fig, wave, tab, many ? 'many' : ''].join(' ');
    if (document.documentElement.scrollWidth > innerWidth) add('横にはみ出す ' + (document.documentElement.scrollWidth - innerWidth), at);
    const panels = [...document.querySelectorAll('header, #ops, .story, #main, .minis > section, .metersp, .values, #changes')].filter((e) => box(e).width > 0);
    panels.forEach((a, i) => panels.slice(i + 1).forEach((b) => { if (hit(box(a), box(b))) add('欄が重なる ' + a.className + ' / ' + b.className, at); }));
    for (const e of [document.querySelector('header'), document.querySelector('#ops'), document.querySelector('.metersp'), document.querySelector('#main'), ...document.querySelectorAll('.minis > section'), document.querySelector('.values')]) if (box(e).width > 0 && e.scrollWidth > e.clientWidth + 1) add('中身が横にはみ出す ' + (e.id || e.className) + ' ' + (e.scrollWidth - e.clientWidth), at);
    for (const e of document.querySelectorAll('.meters dd, .meters small')) if (e.scrollWidth > e.clientWidth + 1) add('計測が切れる', at + ' ' + e.textContent);
    // 狭い窓では、解説と選んだ図が一度に入る（UI-01）。幅 480 未満で高さ 544 未満（終わりの 3 通り）は、約束しないので、ほかの検査だけをする。P23
    if (innerWidth < 768 && (innerWidth >= 480 || innerHeight >= 544)) { const [a, b] = [box(document.querySelector('.story')), box(document.querySelector('#main'))]; const d = Math.max(a.bottom, b.bottom) - Math.min(a.top, b.top); if (d > innerHeight) add('解説と図が一度に入らない ' + Math.round(d - innerHeight), at); if (box(document.querySelector('#big')).height < 120) add('図が小さすぎる', at + ' ' + box(document.querySelector('#big')).height); }
    if (innerWidth >= 1280 && box(document.querySelector('#ops')).height > 80) add('操作が 3 段になる', at);
    const row = document.querySelector('#changes'); if (box(row).height < 17 || (!many && row.scrollHeight > row.clientHeight + 1)) add('標準と違う値が見えない', at + ' ' + box(row).height);
    const st = document.querySelector('.story'); if (st.clientHeight < 60 || box(document.querySelector('#vb')).top + 20 > box(document.querySelector('.values')).bottom) add('解説か値の欄がつぶれる', at);
    const metersBox = document.querySelector('.metersp'); if (metersBox.scrollHeight > metersBox.clientHeight + 1) add('計測が縦に切れる', at);
    if (promised) { if (document.documentElement.scrollHeight > innerHeight + 1) add('約束した高さで送る ' + (document.documentElement.scrollHeight - innerHeight), at); for (const e of panels) if (box(e).bottom > innerHeight + 1) add('窓の外 ' + (e.id || e.className), at); }
    for (const svg of document.querySelectorAll('.box svg')) { const r = box(svg); if (r.width === 0) continue; const texts = [...svg.querySelectorAll('text')]; const boxes = texts.map(box);
      boxes.forEach((b, i) => { if (b.left < r.left - 1 || b.right > r.right + 1 || b.top < r.top - 1 || b.bottom > r.bottom + 2) add('図の文字がはみ出す ' + svg.parentNode.id, at + ' ' + texts[i].textContent); boxes.slice(i + 1).forEach((c, j) => { if (hit(b, c, 2.5)) add('図の文字が重なる ' + svg.parentNode.id, at + ' ' + texts[i].textContent + ' × ' + texts[i + 1 + j].textContent); }); }); }
    if (scene === 'rod' && fig === 'plant' && tab === 'values' && lang === 'ja' && !many) Object.assign(heights, { page: document.documentElement.scrollHeight, big: Math.round(box(document.querySelector('#big')).height), mini: Math.round(box(document.querySelector('#m1')).height), values: Math.round(box(document.querySelector('.values')).height), ops: Math.round(box(document.querySelector('#ops')).height), lead: Math.round(box(document.querySelector('#main')).bottom - box(document.querySelector('.story')).top) });
  }
  return { count, heights, out: Object.entries(out).map(([k, v]) => [k, v.length, v.slice(0, 3)]) };
})()`;
const page = await launch(); let total = 0, bad = 0;
for (const [i, [w, h]] of SIZES.entries()) {
  if (i % parts !== part) continue;
  await page.size(w, h); await page.open(new URL('./layout.html', import.meta.url).href);
  const { count, heights, out } = await page.run(probe); total += count;
  console.log(`${w}×${h} ${JSON.stringify(heights)}`);
  for (const [k, n, v] of out) { bad += n; console.log(`   ${k}: ${n} 例 ${v.join(' | ')}`); }
}
console.log(`${total} 通り、見つかったもの ${bad}`, page.errors); await page.close();
