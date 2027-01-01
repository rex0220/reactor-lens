// 起動の解説が、欄の中を送らずに入るかを、本物の Chrome で測る（設計書の付録 C.31。C.24 の表と同じ 9 つの窓）
// 使い方: npm run build && npx vite preview --port 4417 を動かしてから、node check-scroll.mjs
import { launch } from '../phase1/chrome.mjs';
const SIZES = [[1920, 1080], [1440, 900], [820, 1180], [1366, 768], [390, 844], [1280, 720], [1024, 768], [1200, 600], [768, 680]];
// 実験ごとの、1 区間の長さと、進める回数。合わせて 16 件ずつ（始まりを含む）。PLANS='{"auto-step-1":[["1 分",6],["10 分",9]]}' のように、ほかの実験も選べる（付録 C.38）
const PLANS = process.env.PLANS ? JSON.parse(process.env.PLANS) : { 'startup-approach-1': [['1 分', 15]], 'startup-critical-1': [['1 分', 6], ['10 分', 9]] };
const page = await launch();
await page.size(1280, 800); await page.open(process.env.ADDRESS ?? 'http://localhost:4417/');
await page.run(`(() => {
  const one = (s) => document.querySelector(s);
  const frame = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
  const quiet = async () => { let old = ''; for (let same = 0, i = 0; same < 3 && i < 600; i += 1) { await frame(); const now = one('.story').innerHTML + one('.controls').innerHTML; same = now === old ? same + 1 : 0; old = now; } };
  const button = (name) => [...document.querySelectorAll('.controls button')].find((e) => e.textContent === name);
  window.lang = async (name) => { one('button[lang=' + name + ']').click(); await quiet(); };
  window.choose = async (id) => { const e = one('select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, id); e.dispatchEvent(new Event('change', { bubbles: true })); await quiet(); };
  window.click = async (name) => { button(name).click(); await quiet(); };
  window.over = async (w, h) => { for (let i = 0; i < 100 && (innerWidth !== w || innerHeight !== h); i += 1) await frame(); await frame(); const e = one('.story .scroll-pane'); return { over: e.scrollHeight - e.clientHeight, line: parseFloat(getComputedStyle(e.firstElementChild).lineHeight) }; };
})()`);
const sum = new Map(SIZES.map(([w, h]) => [`${w} × ${h}`, { ja: 0, en: 0, lines: 0 }]));
let records = 0;
/** 測った記録の見出し。進んでいることを、目で確かめる */
const heads = [];
const measure = async () => {
  records += 1;
  heads.push(await page.run(`document.querySelector('.story h2').textContent`));
  for (const language of ['ja', 'en']) {
    await page.run(`lang('${language}')`);
    for (const [w, h] of SIZES) {
      await page.size(w, h);
      const { over, line } = await page.run(`over(${w}, ${h})`);
      const row = sum.get(`${w} × ${h}`);
      if (over > 1) { row[language] += 1; row.lines = Math.max(row.lines, Math.ceil(over / line)); }
    }
  }
  await page.run(`lang('ja')`);
};
for (const [id, plan] of Object.entries(PLANS)) {
  await page.size(1280, 800);
  await page.run(`choose('${id}')`);
  await measure();
  for (const [length, times] of plan) {
    await page.run(`click('${length}')`);
    for (let i = 0; i < times; i += 1) { await page.run(`click('Step ▶')`); await measure(); }
  }
}
console.log(heads.join(' / '));
console.log(`${records} 件。送りが要る件数（日本語・英語）と、最大の行数`);
for (const [size, { ja, en, lines }] of sum) console.log(`${size}: ${ja}・${en}、${lines} 行`);
if (page.errors.length > 0) console.log('例外', page.errors);
await page.close();
