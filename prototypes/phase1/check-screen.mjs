// 製品の画面を、窓 38 通りで調べる（設計書 5.14・6.8・7.8・9.8・10.8、付録 C.7・C.17・C.23・C.37・C.42）。
// 使い方: npm run build && npx vite preview --port 4417 を動かしてから、node check-screen.mjs [何組目] [組の数] [文字の大きさ（%）] [写真を置く場所]。組は、場面で分ける。6 組ずつ動かす
// 場面は 1 度だけ作り、同じ場面のまま、窓の大きさだけを替えて調べる。写真は、その組の最後の場面で撮る
// SCENES=谷,負荷を下げて 1 日 のように、場面も選べる
import { launch } from './chrome.mjs';
const SIZES = [[1920,1080],[1680,1050],[1440,900],[1366,768],[1366,650],[1280,800],[1280,720],[1280,600],[1200,600],[1199,680],[1180,820],[1024,768],[1024,680],[900,700],[820,1180],[768,1024],[768,680],[767,544],[767,543],[844,390],[740,360],[667,375],[640,360],[568,320],[480,544],[480,543],[480,320],[479,544],[430,932],[390,844],[390,667],[390,544],[360,740],[320,568],[320,544],[390,500],[360,480],[320,480]];
const [part = 0, parts = 1, percent = 100] = process.argv.slice(2, 5).map(Number);
// 直している間は、ONLY=320x480,1200x600 のように、窓を選べる
const only = process.env.ONLY?.split(',');
const sizes = SIZES.filter(([w, h]) => only?.includes(`${w}x${h}`) ?? true);
const picked = process.env.SCENES?.split(',');
// 前の場面の続きになる場面は、同じ組に入れる
const CHAINS = [['定格'], ['スクラム', '1 時間後'], ['負荷'], ['逃がし弁'], ['組み替え'], ['共有 URL', '知らせ'], ['谷'], ['負荷を下げて 1 日'], ['ホウ素'], ['沸騰水型'], ['流量を下げる'], ['弁を絞る'], ['逃がし弁の開き'], ['仮の原子炉'], ['泡でスクラム'], ['開き始めの逃がし弁'], ['起動', '棒を抜いた後'], ['熱が出た後', '起動のスクラム'], ['自動', '自動で入れている'], ['夜へ下げる', '抜ききった後', '自動を切った後'], ['見どころ 1'], ['見どころ 2'], ['見どころ 3'], ['見どころ 4'], ['見どころ 5']];
const scenes = CHAINS.map((chain) => chain.filter((scene) => picked?.includes(scene) ?? true)).filter((chain) => chain.length > 0).filter((_, i) => i % parts === part).flat();
const shots = process.argv[5];
// 公開した版と比べるときは、その版のビルドを別のポートで出し、ADDRESS=http://localhost:4418/ のように選ぶ
const address = process.env.ADDRESS ?? 'http://localhost:4417/';
const tools = `(() => {
  const out = {}, heights = {}; let count = 0; // 見つかったものと高さは、窓ごとに分ける
  const here = () => innerWidth + '×' + innerHeight;
  const add = (what, where) => { ((out[here()] ??= {})[what] ??= []).push(where); };
  const big = ${percent} > 100, rem = ${percent} * 0.16;
  // 知らせが出ている間は、そのぶん（4rem）だけ、約束する高さが増える
  const isPromised = () => { const room = innerHeight - (one('.notice') ? 64 : 0); return !big && (innerWidth >= 1200 ? room >= 600 : innerWidth >= 768 && room >= 680); };
  const box = (e) => e.getBoundingClientRect();
  const one = (s) => document.querySelector(s);
  const hit = (a, b, m = 1) => a.left < b.right - m && b.left < a.right - m && a.top < b.bottom - m && b.top < a.bottom - m;
  // 図は、大きさの知らせを受けてから描き直す。縦横の比が、いまの大きさと合うまで待つ
  const isFitted = () => [...document.querySelectorAll('svg[role=img]')].every((e) => { const r = e.getBoundingClientRect(), [, , w, h] = e.getAttribute('viewBox').split(' ').map(Number); return r.width === 0 || Math.abs(w / h / (r.width / r.height) - 1) < 0.01; });
  const drawn = async () => { // 並びが 2 回続けて同じになるまで待つ
    let before = ''; for (let i = 0; i < 20; i += 1) { await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); const now = [...document.querySelectorAll('.figure svg, .figure .absolute, .story')].map((e) => JSON.stringify(e.getBoundingClientRect()) + e.getAttribute('viewBox')).join(); if (now === before && isFitted()) return; before = now; }
    add('並びが落ち着かない', innerWidth + '');
  };
  const controls = () => [...one('.controls').querySelectorAll('button')];
  // 計算が 0.3 秒より短ければ「止める」に替わらないので、履歴が 0.5 秒動かなくなるまで待つ。計算の途中に押したものは、効かない
  const now = () => one('.controls button').textContent + one('.controls input[aria-valuetext*=" / "]').getAttribute('aria-valuetext');
  const press = async (i) => { controls()[i].click(); for (let before = '', same = 0; same < 10 || before.startsWith('■'); ) { await new Promise((ok) => setTimeout(ok, 50)); same = now() === before ? same + 1 : 0; before = now(); } await drawn(); };
  const choose = async (id) => { const s = one('select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, id); s.dispatchEvent(new Event('change', { bubbles: true })); await drawn(); };
  const NEXT = 3; // 次のできごとまで
  const slide = async (min, max, step, value) => { const e = one('.controls input[min="' + min + '"][max="' + max + '"][step="' + step + '"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, value); e.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((ok) => setTimeout(ok, 400)); await drawn(); };
  const SCENES = {
    '定格': () => choose('steady-1'),
    'スクラム': async () => { await choose('pump-stop-1'); await press(NEXT); await press(NEXT); },
    '1 時間後': async () => { await press(NEXT); },
    '負荷': async () => { await choose('load-drop-1'); await press(NEXT); await press(NEXT); },
    // 自動スクラムを切って負荷を 10% にすると、逃がし弁が何度も開く。印と履歴が増える
    '逃がし弁': async () => { await choose('steady-1'); [...document.querySelectorAll('.controls input[type=checkbox]')].at(-1).click(); await slide(0, 110, 1, 10); for (let i = 0; i < 6; i += 1) await press(NEXT); await slide(0, 100, 0.5, 60); await press(NEXT); },
    // 動かしてから、3 つの値と自動スクラムを変えて組み替え、同じ時刻の表と、「標準と違う値」がいちばん多い所を見る
    '組み替え': async () => {
      await choose('rod-out-1'); await press(NEXT); await press(NEXT);
      [...document.querySelectorAll('.controls input[type=checkbox]')].at(-1).click();
      segments(['詳しい値', 'Details']).children[1].click(); await drawn();
      for (const e of document.querySelectorAll('.fields input[type=text]')) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '-0.123456789'); e.dispatchEvent(new Event('input', { bubbles: true })); }
      await drawn(); one('.fields input[type=checkbox]').click(); await drawn();
      one('.values button[type=submit]').click(); await drawn(); await press(NEXT); await press(NEXT); await slide(0, 110, 1, 90); await slide(50, 110, 1, 95);
      if (document.querySelectorAll('[data-change]').length < 6) add('標準と違う値が足りない', '');
    },
    // 途中から始まる履歴。クリップボードを替えて、画面が作った URL を、この画面で開く
    '共有 URL': async () => {
      let copied = ''; clipboard({ writeText: async (text) => { copied = text; } });
      await choose('pump-stop-1'); await press(NEXT); await press(NEXT); await copy();
      location.hash = copied.split('#')[1]; await new Promise((ok) => setTimeout(ok, 100)); await drawn();
      if (!one('.story h2').textContent.includes(':') || one('.controls input[aria-valuetext*=" / "]').max !== '1') add('共有 URL で開いていない', one('.story h2').textContent);
    },
    // 手でコピーする欄。知らせの中で、いちばん場所を取る
    '知らせ': async () => { clipboard(undefined); await copy(); if (!one('.notice input')) add('知らせが出ない', ''); },
    // キセノンとホウ素を計算する実験。操作の欄が 1 行ふえ、反応度の内訳が 7 行、波形の組が 3 つになる
    '谷': async () => { await choose('xenon-pit-1'); for (let i = 0; i < 4; i += 1) await press(NEXT); },
    '負荷を下げて 1 日': async () => { await choose('xenon-day-1'); await press(NEXT); await press(NEXT); },
    // 目標の欄に、受け付けない数を書いたまま。範囲の知らせを、欄の下に重ねる
    'ホウ素': async () => {
      await choose('boron-dilute-1'); await press(NEXT); await goal('2000'); await press(NEXT); await goal('3000');
      if (!one('.controls [aria-invalid=true]')) add('範囲の知らせが出ない', '');
    },
    // 沸騰水型。波形の「温度・圧力・泡」が 4 段になる
    '沸騰水型': () => choose('bwr-steady-1'),
    '流量を下げる': async () => { await choose('bwr-flow-1'); await press(NEXT); await press(NEXT); },
    '弁を絞る': async () => { await choose('bwr-valve-1'); await press(NEXT); await press(NEXT); if (!locked('弁')) add('スクラムの後に弁を押せる', ''); },
    // 流量を下げてから圧力の調整を切ると、弁の開きに端数が付く。自動スクラムも切って弁を閉めると、逃がし弁が開く
    '逃がし弁の開き': async () => {
      await choose('bwr-flow-1'); await press(NEXT); await press(NEXT); await tick('圧力の調整'); await tick('自動スクラム');
      if (!/^\\d+\\.\\d\\d%$/.test(knob('弁').getAttribute('aria-valuetext'))) add('弁の開きに端数が無い', knob('弁').getAttribute('aria-valuetext'));
      await slide(0, 110, 1, 0); for (let i = 0; i < 2; i += 1) await press(NEXT);
      segments(['大きく見る図', 'Large figure']).children[0].click(); await drawn();
      if (one('[data-part=relief]').dataset.open !== 'true') add('逃がし弁が開かない', '');
    },
    // 仮の原子炉の断りと、いちばん多い「標準と違う値」
    '仮の原子炉': async () => {
      await choose('bwr-void-1'); await press(NEXT); await press(NEXT); await tick('自動スクラム'); await tick('圧力の調整');
      segments(['詳しい値', 'Details']).children[1].click(); await drawn();
      for (const [i, e] of document.querySelectorAll('.fields input[type=text]').entries()) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ['-1.23456789', '12.3456789'][i]); e.dispatchEvent(new Event('input', { bubbles: true })); }
      await drawn(); one('.fields input[type=checkbox]').click(); await drawn();
      one('.values button[type=submit]').click(); await drawn(); await press(NEXT); await press(NEXT); await tick('圧力の調整'); await slide(60, 102, 1, 90); await slide(0, 110, 1, 95);
      if (document.querySelectorAll('[data-change]').length < 7 || !one('[data-change=void] .text-changed ~ .text-changed')) add('標準と違う値か、断りが足りない', String(document.querySelectorAll('[data-change]').length));
    },
    // 手動でスクラムして 6 秒。反応度が −5,000 pcm を下回り、波形の目盛りに「−10,000」と書く（3E-04）
    '泡でスクラム': async () => {
      await choose('bwr-steady-1'); controls().findLast((e) => e.textContent === 'スクラム').click(); await drawn();
      for (let i = 0; i < 6; i += 1) await step();
    },
    // 自動スクラムを切って弁を 80% で止めると、逃がし弁が開き始めた所で止まる。図には「<1%」と書く（3E-02）
    '開き始めの逃がし弁': async () => {
      await choose('bwr-steady-1'); await tick('自動スクラム'); await tick('圧力の調整'); await slide(0, 110, 1, 80); await press(NEXT);
      segments(['大きく見る図', 'Large figure']).children[0].click(); await drawn();
      if (one('[data-part=relief]').dataset.open !== 'true' || !/1% 未満/.test(one('.figure svg').getAttribute('aria-label'))) add('逃がし弁が開き始めでない', one('.figure svg').getAttribute('aria-label'));
    },
    // 起動。波形の組は 3 つで、小さい値の書き方。始めは「7.7×10⁻⁸%」（8.8）
    '起動': () => choose('startup-approach-1'),
    // 動いている間の「いまの増え方で、10 倍まで 59 分 59 秒」と「釣り合う量は 1.90 倍」。棒は、つまみで抜く
    '棒を抜いた後': async () => {
      await slide(0, 100, 0.5, 60); await press(NEXT); await long('1 分'); await step();
      if (!/いまの増え方で、10 倍まで \\d+ 分 \\d+ 秒/.test(one('.meters').textContent)) add('10 倍までの時間が出ない', one('.meters').textContent);
    },
    // 1 時間後。倍率が「2,840 万倍」「28.4 million」になる
    '熱が出た後': async () => { await choose('startup-critical-1'); for (let i = 0; i < 3; i += 1) await press(NEXT); if (!/2,8\\d0 万倍/.test(one('.meters').textContent)) add('倍率が違う', one('.meters').textContent); },
    // 波形の反応度の段に「−10,000」と書く
    '起動のスクラム': async () => { controls().findLast((e) => e.textContent === 'スクラム').click(); await drawn(); await long('1 分'); await step(); await step(); },
    // 制御棒の自動の調整（9.8）。6 つ目の計測が「1 次系の温度」に替わり、波形の組と、「直前へ」のボタンが 1 つずつふえる
    '自動': async () => { await choose('auto-step-1'); await plant(); if (!/自動$/.test(rodMode())) add('自動と出ない', rodMode()); },
    // 10 秒に負荷を下げて、3 秒後。系統図に「自動 ↓」と書く
    '自動で入れている': async () => { await press(NEXT); await long('1 秒'); for (let i = 0; i < 3; i += 1) await step(); await plant(); if (!/自動で入れている/.test(rodMode())) add('入れているところでない', rodMode()); },
    // 負荷を下げ始めて 0.1 秒。いちばん長い「いま 100.0%」と、操作の欄がいちばん多い組み合わせ
    '夜へ下げる': async () => { await choose('auto-night-1'); await press(NEXT); await long('0.1 秒'); await step(); if (loadNow() !== 'いま 100.0%') add('いまの負荷が違う', loadNow()); },
    // 朝に戻し始めて、抜ききった 1 分後。負荷も動いている途中
    '抜ききった後': async () => { await press(NEXT); await press(NEXT); await long('1 分'); await step(); segments(['詳しい値', 'Details']).children[0].click(); await drawn(); if (!/もう抜けない/.test(one('.values').textContent) || !/^いま 7\\d\\.\\d%$/.test(loadNow())) add('抜ききったところでない', loadNow()); },
    // 自動の調整も切って組み替え、「標準と違う値」がいちばん多い所
    '自動を切った後': async () => {
      await tick('自動'); await tick('自動スクラム');
      segments(['詳しい値', 'Details']).children[1].click(); await drawn();
      for (const e of document.querySelectorAll('.fields input[type=text]')) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '-0.123456789'); e.dispatchEvent(new Event('input', { bubbles: true })); }
      await drawn(); one('.fields input[type=checkbox]').click(); await drawn();
      one('.values button[type=submit]').click(); await drawn(); await press(NEXT); await goal('2000'); await press(NEXT); await slide(15, 100, 1, 90); await slide(50, 110, 1, 95); await plant();
      if (document.querySelectorAll('[data-change]').length < 8 || !/手動/.test(rodMode())) add('標準と違う値が足りない', document.querySelectorAll('[data-change]').length + rodMode());
    },
  };
  // 見どころ（10.4）。実験を 3 つずつに分け、図の代わりに、実験と、始めのまま・進めて戻した後（長い頭の言葉）を替える
  const GUIDES = 3;
  const guided = async (figure) => {
    const ids = [...one('select').options].map((e) => e.value); const id = ids[(Number(scene.slice(-1)) - 1) * GUIDES + (figure >> 1)];
    await choose(id);
    if (figure % 2 === 1) { await press(2); if (one('[data-guide]')) add('進めても見どころが消えない', id); await press(1); }
    if (one('[data-guide]')?.dataset.guide !== id || (one('[data-guide] b strong') !== null) !== (figure % 2 === 1)) add('見どころが違う', id + ' ' + figure);
  };
  const checkGuide = (at) => {
    const [guide, pane, title, button, more] = ['[data-guide]', '.story .scroll-pane', '.story h2', '.story button', '[data-guide] > span'].map(one);
    if (pane.scrollTop !== 0 || box(guide).top < box(pane).top - 1) add('見どころの初めが隠れる', at);
    if (isPromised() && box(guide).bottom > box(pane).bottom) add('見どころが終わりまで入らない ' + Math.round(box(guide).bottom - box(pane).bottom), at);
    if (!isPromised() && box(guide).bottom > box(pane).bottom && pane.scrollHeight <= pane.clientHeight) add('見どころの終わりまで送れない', at);
    // ボタンには、押せる広さを足す、見えない余白がある（上下左右に 4 分の 1 rem）
    if (hit(box(title), box(button), 0) || box(button).right > box(one('.story')).right || box(button).left < box(one('.story')).left || button.scrollWidth > button.clientWidth + rem / 4 + 1) add('案内のボタンが重なるか、切れる', at);
    if (more !== null && (getComputedStyle(more).display !== 'none') !== (innerWidth < 48 * rem)) add('操作の場所の 1 文の出し方が違う', at);
    const lines = (heights[here()] ??= {}); lines['見どころの余り'] = Math.min(lines['見どころの余り'] ?? 1e9, Math.round(box(pane).bottom - box(guide).bottom));
  };
  /** 系統図の読み上げの、制御棒を動かしているもの。操作の欄の、いまの負荷 */
  const rodMode = () => [...document.querySelectorAll('svg[role=img]')].map((e) => e.getAttribute('aria-label')).find((name) => name.startsWith('系統図')).split('、').slice(1, 3).join();
  const plant = async () => { segments(['大きく見る図', 'Large figure']).children[0].click(); await drawn(); };
  const loadNow = () => one('[data-part=load-now]').textContent;
  /** 1 区間の長さを選ぶ */
  const long = async (name) => { [...segments(['1 区間', 'Section']).children].find((e) => e.textContent === name).click(); await drawn(); };
  const step = () => press(controls().findIndex((e) => e.textContent === 'Step ▶'));
  /** 操作のつまみと入り切りを、日本語の名前で選ぶ。見える字の始まりで比べる */
  const labels = () => [...document.querySelectorAll('.controls label')].filter((e) => !e.querySelector('label'));
  const knob = (name) => labels().find((e) => e.textContent.startsWith(name) && e.querySelector('input[type=range]')).querySelector('input');
  const locked = (name) => knob(name).disabled;
  const tick = async (name) => { labels().find((e) => e.textContent.startsWith(name) && e.querySelector('input[type=checkbox]')).querySelector('input').click(); await new Promise((ok) => setTimeout(ok, 50)); await drawn(); };
  const SLOW = ['谷', '負荷を下げて 1 日', 'ホウ素', '夜へ下げる', '抜ききった後', '自動を切った後'];
  const goal = async (value) => { const e = one('.controls input[inputmode=numeric]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, value); e.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((ok) => setTimeout(ok, 400)); await drawn(); };
  const clipboard = (value) => Object.defineProperty(navigator, 'clipboard', { configurable: true, value });
  const copy = async () => { one('header button').click(); await new Promise((ok) => setTimeout(ok, 100)); await drawn(); };
  const segments = (label) => [...document.querySelectorAll('[role=group]')].find((e) => label.includes(e.getAttribute('aria-label')));
  const resized = async (w, h) => { for (let i = 0; i < 100 && (innerWidth !== w || innerHeight !== h); i += 1) await new Promise((ok) => requestAnimationFrame(ok)); if (innerWidth !== w || innerHeight !== h) throw new Error('窓が替わらない ' + w + '×' + h); };
  let scene = '', turn = 0, lang = 'ja', fig = 0, isSlow = false, isBwr = false, isStartup = false, isAuto = false;
  /** 場面を作る。図の数を返す */
  const start = async (name) => {
    [scene, turn] = [name, Object.keys(SCENES).indexOf(name)];
    one('button[lang=ja]').click(); await drawn(); // 前の場面は、英語で終わっている
    if (isGuide()) return GUIDES * 2;
    await SCENES[name]();
    know();
    if (isSlow !== SLOW.includes(scene)) add('計算する実験かどうかが違う', scene);
    return (isSlow || isStartup ? 5 : 4) + (isAuto ? 1 : 0);
  };
  const isGuide = () => scene.startsWith('見どころ');
  /** いまの実験の種類を読む */
  const know = () => {
    isSlow = one('.page.slow') !== null;
    isStartup = one('select').value.startsWith('startup');
    isAuto = one('.page.auto') !== null; // 幅 1440 より狭い窓では、3 段になる（9.8）
    isBwr = one('select').value.startsWith('bwr'); // 英語では字が長く、幅 1280 だけ 3 段になる（付録 C.23）
  };
  /** 図は、系統図・反応度・波形（出力と反応度）・波形（温度と圧力）・波形（キセノン。計算する実験だけ）。起動では、波形が、起動・出力と反応度・温度と圧力の 3 つ。自動の調整では、その組が先頭にふえる。横軸の長さと値の欄は、場面と図ごとに替える */
  const show = async (language, figure) => {
    [lang, fig] = [language, figure];
    one('button[lang=' + lang + ']').click(); await drawn();
    if (isGuide()) { await guided(fig); know(); return; }
    segments(['大きく見る図', 'Large figure']).children[Math.min(fig, 2)].click(); await drawn();
    if (fig >= 2) { segments(['波形に出す値', 'Values in the waveform']).children[fig - 2].click(); segments(['横軸の長さ', 'Time span']).children[[0, 0, 2, 1, 3, 1, 1, 0, 4, 3, 2, 0, 1, 0, 1, 2, 0, 1, 2, 1, 2, 2, 1, 1, 3, 2, 3][turn]].click(); await drawn(); }
    segments(['詳しい値', 'Details']).children[[0, 3, 1, 2][(fig + turn) % 4]].click(); await drawn();
  };
  /** いまの場面を、窓の大きさを替えて調べる。狭い窓では、畳んだ欄を開いた所も */
  const check = async (w, h) => {
    await resized(w, h);
    for (const open of innerWidth < 48 * rem ? [false, true] : [false]) {
      const more = one('button[aria-expanded]');
      if ((more.getAttribute('aria-expanded') === 'true') !== open) more.click();
      await drawn(); count += 1;
      const at = [scene, lang, fig, open ? '開' : ''].join(' ');
      if (isGuide()) checkGuide(at);
      if (document.documentElement.scrollWidth > innerWidth) add('横にはみ出す ' + (document.documentElement.scrollWidth - innerWidth), at);
      const panels = [...document.querySelectorAll('header, .notice, .controls, .story, .figure, .minis > section, .meters-panel, .values, .changes')].filter((e) => box(e).width > 0);
      panels.forEach((a, i) => panels.slice(i + 1).forEach((b) => { if (hit(box(a), box(b))) add('欄が重なる ' + a.className.slice(0, 40) + ' / ' + b.className.slice(0, 40), at); }));
      for (const e of panels) if (e.scrollWidth > e.clientWidth + 1) add('中身が横にはみ出す ' + e.className.slice(0, 40) + ' ' + (e.scrollWidth - e.clientWidth), at);
      for (const e of document.querySelectorAll('.scroll-pane')) if (box(e).width > 0 && e.scrollWidth > e.clientWidth + 1) add('送る欄が横にはみ出す ' + e.className.slice(0, 40) + ' ' + (e.scrollWidth - e.clientWidth), at);
      for (const e of document.querySelectorAll('.changes button, .values input, .values table')) if (box(e).width > 0 && box(e).right > innerWidth) add('組み替えの部品が窓の外', at + ' ' + e.textContent.slice(0, 20));
      for (const e of document.querySelectorAll('.controls button, .controls label, header button, header h1, .notice button, .notice p, .figure button, .values button')) if (box(e).width > 0 && (e.scrollWidth > e.clientWidth + 1 || box(e).right > innerWidth)) add('操作の文字が切れる', at + ' ' + e.textContent);
      for (const e of document.querySelectorAll('.meters dt, .meters dd')) if (box(e).width > 0 && (e.scrollWidth > e.clientWidth + 1 || box(e).right > box(one('.meters-panel')).right)) add('計測が切れる', at + ' ' + e.textContent);
      if (isAuto) { const goal = document.querySelector('.meters > :nth-child(6) .meter-note'); if (goal === null || box(goal).height === 0 || !/目標|target/.test(goal.textContent)) add('目標の温度が見えない', at); } // UI-30、P119
      if (!big && innerWidth < 768 && (innerWidth >= 480 || innerHeight >= 544)) { const [a, b] = [box(one('.story')), box(one('.figure'))]; const d = Math.max(a.bottom, b.bottom) - Math.min(a.top, b.top); if (d > innerHeight) add('解説と図が一度に入らない ' + Math.round(d - innerHeight), at); }
      const area = one('.figure .absolute'); if (box(area).height < 120) add('図が小さすぎる', at + ' ' + box(area).height);
      if (!big && innerWidth >= 1280 && box(one('.controls')).height > (isSlow || (isAuto && innerWidth < 1440) || (isBwr && lang === 'en' && innerWidth < 1300) ? 110 : 80)) add('操作の段が多い', at + ' ' + box(one('.controls')).height);
      const tip = one('.controls [aria-invalid=true] ~ span[id]'); if (tip && (tip.scrollWidth > tip.clientWidth + 1 || box(tip).left < 0 || box(tip).right > innerWidth)) add('範囲の知らせが窓の外', at);
      const m = one('.meters-panel'); if (m.scrollHeight > m.clientHeight + 1) add('計測が縦に切れる', at);
      if (box(one('.story')).height < 30 || box(one('.values')).height < 50) add('解説か値の欄がつぶれる', at);
      if (box(one('.changes')).height < 17) add('標準と違う値が見えない', at);
      // キセノンを計算する実験で、「標準と違う値」が 2 段になると、日本語の幅 768 では 13 ピクセル長くなる。v1.3.0 からある（付録 C.37）
      const known = isSlow && lang === 'ja' && innerWidth === 768 && scene === '自動を切った後' ? 13 : 0;
      if (isPromised()) { if (document.documentElement.scrollHeight > innerHeight + 1 + known) add('約束した高さで送る ' + (document.documentElement.scrollHeight - innerHeight), at); for (const e of panels) if (box(e).bottom > innerHeight + 1 + known) add('窓の外 ' + e.className.slice(0, 40), at); }
      for (const svg of document.querySelectorAll('svg')) { const r = box(svg); if (r.width === 0) continue; const texts = [...svg.querySelectorAll('text')]; const boxes = texts.map(box);
        for (const t of texts) if (parseFloat(getComputedStyle(t).fontSize) * svg.getScreenCTM().a < 11.99) add('図の文字が小さい', at);
        boxes.forEach((b, i) => { if (b.left < r.left - 1 || b.right > r.right + 1 || b.top < r.top - 1 || b.bottom > r.bottom + 2) add('図の文字がはみ出す', at + ' ' + texts[i].textContent); boxes.slice(i + 1).forEach((c, j) => { if (hit(b, c, 2.5)) add('図の文字が重なる', at + ' ' + texts[i].textContent + ' × ' + texts[i + 1 + j].textContent); }); }); }
      if (['定格', '谷', '沸騰水型', '起動', '自動', '夜へ下げる'].includes(scene) && fig === 0 && lang === 'ja' && !open) (heights[here()] ??= {})[scene] = ({ page: document.documentElement.scrollHeight, figure: Math.round(box(area).height), values: Math.round(box(one('.values')).height), controls: Math.round(box(one('.controls')).height), text: one('.figure svg').getAttribute('font-size').slice(0, 4), mini: Math.round(box(one('.minis > section') ?? document.body).height) });
    }
  };
  const result = () => ({ count, heights, out: Object.fromEntries(Object.entries(out).map(([at, each]) => [at, Object.entries(each).map(([k, v]) => [k, v.length, v.slice(0, 3)])])) });
  window.tools = { names: [...Object.keys(SCENES), ...[1, 2, 3, 4, 5].map((i) => '見どころ ' + i)], start, show, check, resized, result };
})()`;
const began = performance.now();
const page = await launch({ text: (16 * percent) / 100 });
// 途中を見せずに、すぐ着かせる
await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
const sized = async (w, h) => { await page.size(w, h); await page.run(`tools.resized(${w}, ${h})`); };
await page.size(1280, 800); await page.open(address);
if (await page.run('parseFloat(getComputedStyle(document.documentElement).fontSize)') !== (16 * percent) / 100) throw new Error('文字の大きさが変わっていません');
await page.run(tools);
if (JSON.stringify(await page.run('tools.names')) !== JSON.stringify(CHAINS.flat())) throw new Error('場面の一覧が合いません');
for (const scene of scenes) {
  await sized(1280, 800);
  const figures = await page.run(`tools.start('${scene}')`);
  for (const lang of ['ja', 'en']) for (let fig = 0; fig < figures; fig += 1) {
    await page.run(`tools.show('${lang}', ${fig})`);
    for (const [w, h] of sizes) { await page.size(w, h); await page.run(`tools.check(${w}, ${h})`); }
  }
}
const { count, heights, out } = await page.run('tools.result()'); let bad = 0;
for (const at of new Set([...sizes.map((size) => size.join('×')), ...Object.keys(out)])) {
  console.log(`${at} ${JSON.stringify(heights[at] ?? {})}`);
  for (const [k, n, v] of out[at] ?? []) { bad += n; console.log(`   ${k}: ${n} 例 ${v.join(' | ')}`); }
}
if (shots) { await page.run("tools.show('ja', 2)"); for (const [w, h] of sizes) { await sized(w, h); await page.shot(`${shots}/screen-${percent}-${w}x${h}.png`); } }
console.log(`文字 ${percent}%、${scenes.join('・')}: ${count} 通り、見つかったもの ${bad}。${Math.round((performance.now() - began) / 1000)} 秒`, page.errors); await page.close();
