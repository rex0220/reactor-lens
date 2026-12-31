// 自動の調整のスイッチ・「いま 72.5%」・「直前へ」の 4 つ目・計測の 6 つ目・系統図の 3 行目・波形の組が、窓 38 通りに入るかを、
// いまの画面に字と部品だけを差し込んで測る（設計書 9.8、9.13 の 3 の初め）。使い捨て
// 使い方: npm run build && npx vite preview --port 4417 を動かしてから、node check-fit.mjs [文字の大きさ（%）] [実験] [何番目/いくつに分ける]
import { launch } from '../phase1/chrome.mjs';
const SIZES = [[1920,1080],[1680,1050],[1440,900],[1366,768],[1366,650],[1280,800],[1280,720],[1280,600],[1200,600],[1199,680],[1180,820],[1024,768],[1024,680],[900,700],[820,1180],[768,1024],[768,680],[767,544],[767,543],[844,390],[740,360],[667,375],[640,360],[568,320],[480,544],[480,543],[480,320],[479,544],[430,932],[390,844],[390,667],[390,544],[360,740],[320,568],[320,544],[390,500],[360,480],[320,480]];
const percent = Number(process.argv[2] ?? 100);
const sample = process.argv[3] ?? 'xenon-day-1';
const [nth, parts] = (process.argv[4] ?? '0/1').split('/').map(Number);
const WORDS = {
  ja: { auto: '自動', now: 'いま 72.5%', end: '棒が端', meter: ['1 次系の温度', '306.7 ℃', '目標 306.4 ℃'], mode: '自動 ↓', wave: '自動の調整', lane: '1 次系の温度と、目標（破線）（℃）' },
  en: { auto: 'Auto', now: 'now 72.5%', end: 'Rod end', meter: ['Primary temp.', '306.7 ℃', 'target 306.4 ℃'], mode: 'auto ↓', wave: 'Rod control', lane: 'Primary temp. and target (dashed) (℃)' },
};
const page = await launch({ text: (16 * percent) / 100 });
await page.size(1280, 800);
const address = process.env.ADDRESS ?? 'http://localhost:4417/';
await page.open(`${address}#v=1&e=${sample}&fig=wave`);
await page.run(`window.words = ${JSON.stringify(WORDS)};
window.put = (lang) => {
  const w = words[lang];
  document.querySelector('.page').classList.add('auto');
  const added = []; const undo = [];
  const add = (parent, node, before = null) => { parent.insertBefore(node, before); added.push(node); };
  const knobs = [...document.querySelectorAll('.controls input[type=range]')];
  const labelOf = (i) => i.closest('label');
  const rod = labelOf(knobs[1]); const load = labelOf(knobs[2]);
  // スイッチは、ポンプの入り切りの写し。制御棒のつまみと 1 つの組にする
  const pump = [...document.querySelectorAll('.controls input[type=checkbox]')][1].closest('label');
  const group = document.createElement('div'); group.className = pump.parentElement.className;
  rod.parentElement.insertBefore(group, rod);
  const sw = pump.cloneNode(true); sw.lastChild.nodeValue = w.auto; group.append(sw, rod);
  undo.push(() => { group.parentElement.insertBefore(rod, group); group.remove(); });
  const rodText = rod.querySelector('span'); const old = [rodText.textContent, rodText.className];
  rodText.textContent = '23.6%'; rodText.className = old[1].replace('min-w-10.5', 'min-w-12.5'); undo.push(() => { rodText.textContent = old[0]; rodText.className = old[1]; });
  const now = document.createElement('span'); now.textContent = w.now; now.style.minWidth = 'max-content'; now.dataset.probe = 'now'; add(load, now);
  // 「直前へ」の 4 つ目
  const groups = [...document.querySelectorAll('.controls [role=group]')]; const before = groups.find((g) => g.getAttribute('aria-label') === (lang === 'ja' ? '直前へ' : 'Just before'));
  const last = before.lastElementChild.cloneNode(true); last.textContent = w.end; add(before, last);
  // 計測の 6 つ目
  const cell = document.querySelectorAll('.meters > div')[5]; const was = [...cell.children].map((e) => e.textContent);
  [...cell.children].forEach((e, i) => (e.firstChild.nodeValue = w.meter[i])); undo.push(() => [...cell.children].forEach((e, i) => (e.firstChild.nodeValue = was[i])));
  // 波形の組
  const waves = [...document.querySelectorAll('[role=group]')].find((g) => g.getAttribute('aria-label') === (lang === 'ja' ? '波形に出す値' : 'Values in the waveform'));
  if (waves) { const one = waves.firstElementChild.cloneNode(true); one.textContent = w.wave; add(waves, one, waves.firstElementChild); }
  undo.push(() => document.querySelector('.page').classList.remove('auto'));
  return () => { added.forEach((n) => n.remove()); undo.reverse().forEach((f) => f()); };
};
// 幅 768 の英語で、段がふえないように、選ぶボタンの余白を詰める
document.head.append(Object.assign(document.createElement('style'), { textContent: "@media (min-width: 48rem) and (max-width: 63.99rem) { .page.auto.slow .controls [role='group'] > button { padding-inline: 0.125rem } }" }));
const wait = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
window.look = () => {
  const box = (s) => document.querySelector(s)?.getBoundingClientRect() ?? { height: 0, width: 0 };
  const cut = [...document.querySelectorAll('.controls *, .meters *, .figure *')].filter((e) => e.getBoundingClientRect().width > 0 && !(e instanceof SVGElement) && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && !e.classList.contains('sr-only')).map((e) => (e.textContent ?? '').slice(0, 30) + ' ' + (e.scrollWidth - e.clientWidth));
  const over = [...document.querySelectorAll('.controls *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5).length;
  return { controls: Math.round(box('.controls').height), figure: Math.round(box('.figure .absolute').height), mini: Math.round(box('.minis > section').height), values: Math.round(box('.values').height), page: document.documentElement.scrollHeight, meters: Math.round(box('.meters-panel').height), cut, over };
};
window.fit = async (lang) => {
  const more = [...document.querySelectorAll('.controls button[aria-expanded=false]')][0];
  if (more && more.getBoundingClientRect().width > 0) { more.click(); await wait(); }
  await wait(); const base = look();
  const back = put(lang); await wait(); await wait(); const now = look();
  back(); await wait(); await wait(); const again = look();
  return { base, now, isBack: JSON.stringify(base) === JSON.stringify(again) };
};`);
let bad = 0;
for (const [w, h] of SIZES.filter((_, i) => i % parts === nth)) {
  await page.size(w, h);
  const out = [];
  for (const lang of ['ja', 'en']) {
    await page.run(`document.querySelector('button[lang=${lang}]').click()`);
    await page.run('new Promise((ok) => setTimeout(ok, 60))');
    const { base, now, isBack } = await page.run(`fit('${lang}')`);
    const fresh = now.cut.filter((each) => !base.cut.includes(each));
    bad += fresh.length + now.over;
    const change = ['controls', 'figure', 'mini', 'values', 'meters', 'page'].filter((key) => now[key] !== base[key]).map((key) => `${key} ${base[key]}→${now[key]}`).join(' ');
    out.push(`${lang} ${change || '同じ'}${fresh.length ? ` 切れる「${fresh.join('」「')}」` : ''}${now.over ? ` 外 ${now.over}` : ''}${isBack ? '' : ' （戻らない）'}`);
  }
  console.log(`${w}×${h}  ${out.join('  |  ')}`);
}
console.log(`文字 ${percent}% ${sample}: 切れる字と、外へ出たもの ${bad}`, page.errors);
await page.close();
