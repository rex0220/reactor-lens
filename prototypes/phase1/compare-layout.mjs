// 公開した版と、いまの画面で、加圧水型の主な欄の位置と大きさ、部品が押せるかどうかを比べる（設計書 7.12 の 3RB-07、付録 C.23）。
// 使い方: 公開した版のビルドを 4418、いまのビルドを 4417 で出してから、node compare-layout.mjs [何組目] [組の数] [文字の大きさ（%）]
// 実験を選ぶ欄と、図の説明に添えた炉型の名前は、比べない。窓は check-screen.mjs と同じ 38 通りで、ONLY=320x568 のように選べる。SAMPLES=steady-1 で実験を、STEPS=0 で始めだけを選べる。
import { launch } from './chrome.mjs';
const SIZES = [[1920,1080],[1680,1050],[1440,900],[1366,768],[1366,650],[1280,800],[1280,720],[1280,600],[1200,600],[1199,680],[1180,820],[1024,768],[1024,680],[900,700],[820,1180],[768,1024],[768,680],[767,544],[767,543],[844,390],[740,360],[667,375],[640,360],[568,320],[480,544],[480,543],[480,320],[479,544],[430,932],[390,844],[390,667],[390,544],[360,740],[320,568],[320,544],[390,500],[360,480],[320,480]];
const [part = 0, parts = 1, percent = 100] = process.argv.slice(2, 5).map(Number);
const only = process.env.ONLY?.split(',');
/** 7 つの実験の始めと、次のできごとまで 2 回進めた所で、図 5 通り × 2 言語の、欄と部品の場所を集める */
const probe = `(async () => {
  const out = {};
  const one = (s) => document.querySelector(s);
  const drawn = async () => { let before = ''; for (let i = 0; i < 20; i += 1) { await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); const now = [...document.querySelectorAll('.figure svg, .figure .absolute, .story')].map((e) => JSON.stringify(e.getBoundingClientRect()) + e.getAttribute('viewBox')).join(); if (now === before) return; before = now; } };
  const choose = async (id) => { const s = one('select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, id); s.dispatchEvent(new Event('change', { bubbles: true })); await drawn(); };
  const now = () => one('.controls button').textContent + one('.controls input[aria-valuetext*=" / "]').getAttribute('aria-valuetext');
  const next = async () => { [...one('.controls').querySelectorAll('button')][3].click(); for (let before = '', same = 0; same < 10 || before.startsWith('■'); ) { await new Promise((ok) => setTimeout(ok, 50)); same = now() === before ? same + 1 : 0; before = now(); } await drawn(); };
  const segments = (label) => [...document.querySelectorAll('[role=group]')].find((e) => label.includes(e.getAttribute('aria-label')));
  const round = (value) => Math.round(value * 10) / 10;
  const collect = (at) => {
    const list = [];
    const add = (name, e) => { const { left, top, width, height } = e.getBoundingClientRect(); list.push([name, round(left), round(top + scrollY), round(width), round(height), e.disabled === true || e.getAttribute('aria-disabled') === 'true']); };
    for (const s of ['header', '.controls', '.story', '.figure', '.figure .absolute', '.meters-panel', '.values', '.changes']) add(s, one(s));
    [...document.querySelectorAll('.minis > section')].forEach((e, i) => add('小さい図 ' + i, e));
    for (const e of document.querySelectorAll('header button, .controls button, .controls input, .figure button, .values button')) add((e.getAttribute('aria-label') ?? e.textContent) || e.type, e);
    out[at] = list;
  };
  for (const id of ${JSON.stringify(process.env.SAMPLES?.split(',') ?? ['steady-1', 'rod-out-1', 'load-drop-1', 'pump-stop-1', 'xenon-pit-1', 'xenon-day-1', 'boron-dilute-1'])}) {
    one('button[lang=ja]').click(); await choose(id);
    for (const step of ${process.env.STEPS === '0' ? '[0]' : '[0, 1]'}) {
      if (step === 1) { await next(); await next(); }
      const figures = one('.page.slow') === null ? 4 : 5;
      for (const lang of ['ja', 'en']) for (let fig = 0; fig < figures; fig += 1) {
        one('button[lang=' + lang + ']').click(); await drawn();
        segments(['大きく見る図', 'Large figure']).children[Math.min(fig, 2)].click(); await drawn();
        if (fig >= 2) { segments(['波形に出す値', 'Values in the waveform']).children[fig - 2].click(); await drawn(); }
        collect([id, step, lang, fig].join(' '));
      }
    }
  }
  return out;
})()`;
const page = await launch({ text: (16 * percent) / 100 });
await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
let [compared, bad, locks] = [0, 0, 0];
const round = (value) => Math.round(value * 10) / 10;
for (const [i, [w, h]] of SIZES.entries()) {
  if (only ? !only.includes(`${w}x${h}`) : i % parts !== part) continue;
  const sides = [];
  for (const port of [4418, 4417]) {
    await page.size(w, h); await page.open(`http://localhost:${port}/`);
    sides.push(await page.run(probe));
  }
  const [old, now] = sides;
  const gaps = new Map();
  for (const at of Object.keys(old)) {
    compared += 1;
    if (old[at].length !== now[at].length) { bad += 1; console.log(`${w}×${h} ${at}: 部品の数 ${old[at].length} → ${now[at].length}`); continue; }
    const wrong = old[at].flatMap((each, k) => (JSON.stringify(each) === JSON.stringify(now[at][k]) ? [] : [`${each.join(' ')} → ${now[at][k].slice(1).join(' ')}`]));
    if (wrong.length > 0) { bad += 1; gaps.set(at, wrong); }
  }
  console.log(`${w}×${h} 違い ${gaps.size} / ${Object.keys(old).length}`);
  for (const [at, wrong] of [...gaps].slice(0, 3)) console.log(`   ${at}: ${wrong.length} か所 ${wrong.slice(0, 3).join(' | ')}`);
  // 違いの幅。名前ごとに、左・上・幅・高さの動いた分の、最小と最大と、いまの高さの最小
  const spread = new Map();
  for (const at of gaps.keys()) old[at].forEach((each, k) => {
    const moved = [1, 2, 3, 4].map((i) => round(now[at][k][i] - each[i]));
    if (each[5] !== now[at][k][5]) locks += 1;
    if (moved.every((value) => value === 0)) return;
    const seen = spread.get(each[0]) ?? { low: [0, 0, 0, 0], high: [0, 0, 0, 0], least: Infinity };
    spread.set(each[0], { low: seen.low.map((value, i) => Math.min(value, moved[i])), high: seen.high.map((value, i) => Math.max(value, moved[i])), least: Math.min(seen.least, now[at][k][4]) });
  });
  const groups = new Map(); // 同じ動き方の部品を、1 行にまとめる
  for (const [name, { low, high, least }] of spread) { const key = ['左', '上', '幅', '高さ'].flatMap((what, i) => (low[i] === 0 && high[i] === 0 ? [] : [`${what} ${low[i]}〜${high[i]}`])).join('、') + (name.startsWith('.figure') ? `、いちばん低い ${least}` : ''); groups.set(key, [...(groups.get(key) ?? []), name]); }
  for (const [key, names] of groups) console.log(`   幅: ${names.length} 個（${names.slice(0, 3).join('・')}） ${key}`);
}
console.log(`文字 ${percent}%、${compared} 通りを比べました。違い ${bad}、押せるかどうかの違い ${locks}`, page.errors); await page.close();
