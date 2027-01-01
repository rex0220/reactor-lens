// 製品の画面（6a の実装）を、本物の Chrome で見る。見どころが送らずに入るか、ボタンで案内のその実験の所が開き、閉じるとボタンに戻るか（設計書 10.4・10.5）。
// 使い方: npx vite build && npx vite preview --port 4417 を動かしてから、node prototypes/phase6/check-product.mjs ja|en [何組目/組の数。0/3 なら、3 組に分けた初めの組] [写真を置く所]
// 始めの状態と、1 回進めて始めまで戻した状態（長い頭の言葉）の 2 通りで測る
import { launch } from '../phase1/chrome.mjs';
const SIZES = [[1920,1080],[1680,1050],[1440,900],[1366,768],[1366,650],[1280,800],[1280,720],[1280,600],[1200,600],[1199,680],[1180,820],[1024,768],[1024,680],[900,700],[820,1180],[768,1024],[768,680],[767,544],[767,543],[844,390],[740,360],[667,375],[640,360],[568,320],[480,544],[480,543],[480,320],[479,544],[430,932],[390,844],[390,667],[390,544],[360,740],[320,568],[320,544]];
const [lang, group = '0/1', out] = process.argv.slice(2); const [part, parts] = group.split('/').map(Number);
const page = await launch(); await page.size(1280, 800); await page.open('http://localhost:4417/');
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
await page.run(`document.querySelector('button[lang=${lang}]').click()`);
const ids = (await page.run(`[...document.querySelector('select').options].map((e) => e.value)`)).filter((_, i) => i % parts === part);
const bad = []; const least = new Map();
const key = async (code, k, n) => { for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: n, ...(k === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) }); await wait(120); };
const click = async (x, y) => { for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); await wait(150); };
for (const id of ids) {
  await page.size(1280, 800);
  await page.run(`(async () => { const s = document.querySelector('select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, '${id}'); s.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((ok) => setTimeout(ok, 200)); })()`);
  for (const isBack of [false, true]) {
    if (isBack) {
      // 1 区間進めると消え、1 つ戻すと、頭の言葉が替わって出る
      const gone = await page.run(`(async () => { const press = (i) => document.querySelectorAll('.controls button')[i]; const buttons = [...document.querySelectorAll('.controls button')]; buttons.find((e) => e.textContent === 'Step ▶').click(); await new Promise((ok) => setTimeout(ok, 1200)); const gone = document.querySelector('[data-guide]') === null; buttons.find((e) => /◀/.test(e.textContent) && !e.disabled).click(); await new Promise((ok) => setTimeout(ok, 400)); return gone; })()`);
      if (!gone) bad.push(`${id} 進めても消えない`);
      if (!(await page.run(`document.querySelector('[data-guide] b strong') !== null`))) bad.push(`${id} 戻しても長い頭の言葉が出ない`);
    }
    for (const [w, h] of SIZES) {
      await page.size(w, h);
      const r = await page.run(`(async () => {
        await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
        const q = (s) => document.querySelector(s).getBoundingClientRect();
        const [g, pane, story, figure, button, title] = ['[data-guide]', '.story .scroll-pane', '.story', '.figure', '.story [aria-haspopup]', '.story h2'].map(q);
        const overlap = button.left < title.right && title.left < button.right && button.top < title.bottom && title.top < button.bottom;
        return { left: pane.bottom - g.bottom, top: g.top - pane.top, overlap, out: button.right > innerWidth || document.documentElement.scrollWidth > innerWidth, both: Math.max(story.bottom, figure.bottom) - Math.min(story.top, figure.top) };
      })()`);
      const isPromised = w >= 1200 ? h >= 600 : w >= 768 && h >= 680; const at = `${w}x${h}`;
      least.set(at, Math.min(least.get(at) ?? 1e9, Math.round(r.left)));
      if (isPromised && r.left < 0) bad.push(`${id} ${at} ${isBack ? '戻した' : ''} 見どころが ${r.left.toFixed(1)} はみ出す`);
      if (!isPromised && w < 768 && h >= 544 && r.both > h) bad.push(`${id} ${at} 解説と図 ${Math.round(r.both)}`);
      if (r.overlap) bad.push(`${id} ${at} ボタンと見出しが重なる`);
      if (r.out) bad.push(`${id} ${at} 横にはみ出す`);
    }
  }
  // 本物のマウスで押す
  for (const [w, h] of [[1280, 800], [390, 844]]) {
    await page.size(w, h); await wait(100);
    const at = await page.run(`(() => { const b = document.querySelector('.story [aria-haspopup]'); b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return [r.left - 2, r.top + r.height / 2]; })()`);
    await click(...at); // 見えない余白の所でも押せる
    const opened = await page.run(`(() => { const d = document.querySelector('dialog, [role=dialog]'); const a = document.activeElement; if (!d) return null; const row = a.closest('[data-sample]'); const pane = [...d.querySelectorAll('*')].find((e) => e.contains(a) && e.scrollHeight > e.clientHeight + 1 && getComputedStyle(e).overflowY !== 'visible'); return { tag: a.tagName, id: row?.dataset.sample, y: pane ? a.getBoundingClientRect().top - pane.getBoundingClientRect().top : null, rest: pane ? pane.scrollHeight - pane.clientHeight - pane.scrollTop : null, outline: getComputedStyle(a).outlineStyle, mark: getComputedStyle(row ?? a).boxShadow }; })()`);
    if (opened?.tag !== 'DT' || opened.id !== id || opened.mark === 'none') bad.push(`${id} ${w} 案内が違う ${JSON.stringify(opened)}`);
    else if (opened.y > 20 && opened.rest > 1) bad.push(`${id} ${w} 行が上の端に無い ${JSON.stringify(opened)}`);
    if (out && ['auto-step-1', 'startup-critical-1'].includes(id)) { await wait(100); await page.shot(`${out}/guide-${lang}-${id}-${w}.png`); }
    await key('Escape', 'Escape', 27);
    const back = await page.run(`document.querySelector('dialog[open], [role=dialog]') === null && document.activeElement === document.querySelector('.story [aria-haspopup]')`);
    if (!back) bad.push(`${id} ${w} 閉じてもボタンに戻らない`);
  }
  if (out && ['auto-step-1', 'rod-out-1', 'startup-critical-1'].includes(id)) for (const [w, h] of [[1280, 800], [768, 680], [390, 844]]) { await page.size(w, h); await wait(250); await page.shot(`${out}/story-${lang}-${id}-${w}.png`); }
}
console.log(lang, group, ids.length, '個の実験。だめ', bad.length, bad.slice(0, 40), 'エラー', page.errors);
console.log([...least].map(([k, v]) => `${k}:${v}`).join(' '));
await page.close();
