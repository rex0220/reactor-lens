// 公開した版と、いまの画面で、主な欄の位置と大きさ、部品が押せるかどうかを比べる（設計書 7.12 の 3RB-07、付録 C.23・C.42）。進めた所では、解説の見出しと段落の位置も比べる（始めの状態では、v1.5.0 から見どころが入るので、欄だけ）。
// 使い方: 公開した版のビルドを 4418、いまのビルドを 4417 で出してから、node compare-layout.mjs [何組目] [組の数] [文字の大きさ（%）]。組は、実験で分ける。1 組が Chrome を 2 つ使うので、3 組ずつ動かす
// 計算は、版ごとに 1 度だけ。同じ場面のまま、窓の大きさだけを替えて測る。省いてよい条件は、設計書 7.12
// 実験を選ぶ欄と、図の説明に添えた炉型の名前は、比べない。窓は check-screen.mjs と同じ 38 通りで、ONLY=320x568 のように選べる。SAMPLES=steady-1 で実験を選べる。
import { launch } from './chrome.mjs';
const SIZES = [[1920,1080],[1680,1050],[1440,900],[1366,768],[1366,650],[1280,800],[1280,720],[1280,600],[1200,600],[1199,680],[1180,820],[1024,768],[1024,680],[900,700],[820,1180],[768,1024],[768,680],[767,544],[767,543],[844,390],[740,360],[667,375],[640,360],[568,320],[480,544],[480,543],[480,320],[479,544],[430,932],[390,844],[390,667],[390,544],[360,740],[320,568],[320,544],[390,500],[360,480],[320,480]];
const [part = 0, parts = 1, percent = 100] = process.argv.slice(2, 5).map(Number);
const only = process.env.ONLY?.split(',');
const sizes = SIZES.filter(([w, h]) => only?.includes(`${w}x${h}`) ?? true);
const ids = (process.env.SAMPLES?.split(',') ?? ['steady-1', 'rod-out-1', 'load-drop-1', 'pump-stop-1', 'xenon-pit-1', 'xenon-day-1', 'boron-dilute-1', 'startup-approach-1', 'startup-critical-1', 'auto-step-1', 'auto-night-1', 'bwr-steady-1', 'bwr-flow-1', 'bwr-valve-1', 'bwr-void-1']).filter((_, i) => i % parts === part);
/** 画面の中に置く道具。場面を替えることと、欄と部品の場所を集めること */
const tools = `(() => {
  const one = (s) => document.querySelector(s);
  // 図は、大きさの知らせを受けてから描き直す。縦横の比が、いまの大きさと合うまで待つ
  const isFitted = () => [...document.querySelectorAll('svg[role=img]')].every((e) => { const r = e.getBoundingClientRect(), [, , w, h] = e.getAttribute('viewBox').split(' ').map(Number); return r.width === 0 || Math.abs(w / h / (r.width / r.height) - 1) < 0.01; });
  const drawn = async () => { let before = ''; for (let i = 0; i < 20; i += 1) { await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); const now = [...document.querySelectorAll('.figure svg, .figure .absolute, .story')].map((e) => JSON.stringify(e.getBoundingClientRect()) + e.getAttribute('viewBox')).join(); if (now === before && isFitted()) return; before = now; } };
  const choose = async (id) => { const s = one('select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, id); s.dispatchEvent(new Event('change', { bubbles: true })); await drawn(); };
  const now = () => one('.controls button').textContent + one('.controls input[aria-valuetext*=" / "]').getAttribute('aria-valuetext');
  const next = async () => { [...one('.controls').querySelectorAll('button')][3].click(); for (let before = '', same = 0; same < 10 || before.startsWith('■'); ) { await new Promise((ok) => setTimeout(ok, 50)); same = now() === before ? same + 1 : 0; before = now(); } await drawn(); };
  const segments = (label) => [...document.querySelectorAll('[role=group]')].find((e) => label.includes(e.getAttribute('aria-label')));
  const round = (value) => Math.round(value * 10) / 10;
  const collect = (isMoved) => {
    const list = [];
    const add = (name, e) => { const { left, top, width, height } = e.getBoundingClientRect(); list.push([name, round(left), round(top + scrollY), round(width), round(height), e.disabled === true || e.getAttribute('aria-disabled') === 'true']); };
    for (const s of ['header', '.controls', '.story', '.figure', '.figure .absolute', '.meters-panel', '.values', '.changes']) add(s, one(s));
    [...document.querySelectorAll('.minis > section')].forEach((e, i) => add('小さい図 ' + i, e));
    for (const e of document.querySelectorAll('header button, .controls button, .controls input, .figure button, .values button')) add((e.getAttribute('aria-label') ?? e.textContent) || e.type, e);
    if (isMoved) for (const e of document.querySelectorAll('.story h2, .story .scroll-pane p')) add('解説「' + e.textContent.slice(0, 12) + '」', e);
    return list;
  };
  const resized = async (w, h) => { for (let i = 0; i < 100 && (innerWidth !== w || innerHeight !== h); i += 1) await new Promise((ok) => requestAnimationFrame(ok)); if (innerWidth !== w || innerHeight !== h) throw new Error('窓が替わらない ' + w + '×' + h); };
  window.tools = {
    /** 実験を選ぶ。図の数（計算する実験は、波形の組が 1 つ多い）を返す */
    open: async (id) => { one('button[lang=ja]').click(); await choose(id); return (one('.page.slow') !== null || id.startsWith('startup') ? 5 : 4) + (one('.page.auto') === null ? 0 : 1); },
    next,
    show: async (lang, fig) => {
      one('button[lang=' + lang + ']').click(); await drawn();
      segments(['大きく見る図', 'Large figure']).children[Math.min(fig, 2)].click(); await drawn();
      if (fig >= 2) { segments(['波形に出す値', 'Values in the waveform']).children[fig - 2].click(); await drawn(); }
    },
    collect: async (w, h, isMoved) => { await resized(w, h); await drawn(); return collect(isMoved); },
  };
})()`;
const [began, errors] = [performance.now(), []];
/** 1 つの版を、実験の始めと、次のできごとまで 2 回進めた所で、図 5 通り × 2 言語 × すべての窓で測る。[窓][場面] で返す */
async function gather(port) {
  const page = await launch({ text: (16 * percent) / 100 });
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const all = Object.fromEntries(sizes.map((size) => [size.join('×'), {}]));
  await page.size(1280, 800); await page.open(`http://localhost:${port}/`); await page.run(tools);
  const css = await page.run(`[...document.querySelectorAll('link[rel=stylesheet]')].map((e) => e.href.split('/').at(-1)).join()`);
  for (const id of ids) {
    const figures = await page.run(`tools.open('${id}')`);
    for (const step of [0, 1]) {
      if (step === 1) await page.run('tools.next().then(tools.next)');
      for (const lang of ['ja', 'en']) for (let fig = 0; fig < figures; fig += 1) {
        await page.run(`tools.show('${lang}', ${fig})`);
        for (const [w, h] of sizes) { await page.size(w, h); all[`${w}×${h}`][[id, step, lang, fig].join(' ')] = await page.run(`tools.collect(${w}, ${h}, ${step === 1})`); }
        await page.size(1280, 800); await page.run('tools.collect(1280, 800)');
      }
    }
  }
  errors.push(...page.errors); await page.close();
  return { all, css };
}
const [olds, nows] = await Promise.all([gather(4418), gather(4417)]);
let [compared, bad, locks, grown] = [0, 0, 0, 0];
/** 座標は 0.1 ピクセルに丸めてあるので、足し引きした値は、その分だけ許す */
const same = (a, b) => Math.abs(a - b) <= 0.15;
/**
 * 違いが、見どころで解説の欄が高くなったためだけか（10.4）。狭い並びの、始めの状態だけにある。上限は 14rem。図の欄は、その分、縮むことがある。
 * 題名・操作・解説の上の端は同じ。図の中は解説の伸びた分、図の下は、伸びた分から図の縮んだ分を引いた分だけ、下がる。ほかの部品の、左・幅・高さと、押せるかどうかは、同じ（6-2-02）
 */
const isGrown = (w, at, old, now) => {
  if (w >= 7.68 * percent || at.split(' ')[1] !== '0') return false;
  const [story, figure, longer, other] = [[old, '.story'], [old, '.figure'], [now, '.story'], [now, '.figure']].map(([list, name]) => list.find((each) => each[0] === name));
  const [grow, shrink] = [longer[4] - story[4], figure[4] - other[4]];
  if (grow <= 0.15 || longer[4] > 2.24 * percent + 0.1 || shrink < -0.15) return false;
  return old.every(([name, left, top, width, height, isLocked], k) => {
    const [, ...moved] = now[k]; const down = moved[1] - top;
    if (moved[0] !== left || moved[2] !== width || moved[4] !== isLocked) return false;
    if (name === '.story') return down === 0;
    if (name.startsWith('.figure')) return same(down, grow) && same(height - moved[3], shrink);
    if (moved[3] !== height) return false;
    if (top < story[2] + story[4]) return down === 0;
    return same(down, grow - shrink) || (top < figure[2] + figure[4] && same(down, grow));
  });
};
const round = (value) => Math.round(value * 10) / 10;
for (const name of Object.keys(olds.all)) {
  const [old, now] = [olds.all[name], nows.all[name]];
  const gaps = new Map();
  for (const at of Object.keys(old)) {
    compared += 1;
    if (old[at].length !== now[at].length) { bad += 1; console.log(`${name} ${at}: 部品の数 ${old[at].length} → ${now[at].length}`); continue; }
    const wrong = old[at].flatMap((each, k) => (JSON.stringify(each) === JSON.stringify(now[at][k]) ? [] : [`${each.join(' ')} → ${now[at][k].slice(1).join(' ')}`]));
    if (wrong.length > 0) { if (isGrown(Number(name.split('×')[0]), at, old[at], now[at])) grown += 1; else { bad += 1; gaps.set(at, wrong); } }
  }
  console.log(`${name} 違い ${gaps.size} / ${Object.keys(old).length}`);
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
  for (const [part, { low, high, least }] of spread) { const key = ['左', '上', '幅', '高さ'].flatMap((what, i) => (low[i] === 0 && high[i] === 0 ? [] : [`${what} ${low[i]}〜${high[i]}`])).join('、') + (part.startsWith('.figure') ? `、いちばん低い ${least}` : ''); groups.set(key, [...(groups.get(key) ?? []), part]); }
  for (const [key, names] of groups) console.log(`   幅: ${names.length} 個（${names.slice(0, 3).join('・')}） ${key}`);
}
console.log(`文字 ${percent}%、${compared} 通りを比べました。違い ${bad}（ほかに、狭い並びの始めの状態で、見どころのぶん解説が高くなったもの ${grown}）、押せるかどうかの違い ${locks}。CSS は ${olds.css} → ${nows.css}。${Math.round((performance.now() - began) / 1000)} 秒`, errors);
