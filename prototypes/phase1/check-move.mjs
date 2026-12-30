// 製品の画面の動きを調べる（設計書 5.14、付録 C.7）。使い方は check-screen.mjs と同じ。node check-move.mjs [組: keys / form / run / wave / step / compare / back] [波形の組] [横軸の番号]。form は、キーボードだけで組み替えて戻す。compare は、「前と後」を開いて run と同じことをする。後ろに速さを書けば、それだけ。run help は、使い方の案内を開いたまま測る。back は、「前と後」を開いたまま、10 分の区間の途中へ戻る。slow は、キセノンの波形を 2 日ぶん出したまま、動かして、1 時間と 24 時間を進める
// SAMPLE=xenon-day-1 のように書けば、keys と run と wave で使う実験を替える（設計書 付録 C.17）
import { launch } from './chrome.mjs';
const part = process.argv[2];
const sample = process.env.SAMPLE;
const page = await launch();
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const key = async (name, code, text) => { await page.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key: name, code: name, windowsVirtualKeyCode: code, ...(text ? { text } : {}) }); await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code: name, windowsVirtualKeyCode: code }); };
const click = (name) => page.run(`[...document.querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(name)}).click()`);
const choose = (id) => page.run(`(() => { const s = document.querySelector('select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, '${id}'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const history = () => page.run(`document.querySelector('.controls input[aria-valuetext*=" / "]').getAttribute('aria-valuetext')`);
await page.size(1440, 900); await page.open('http://localhost:4417/'); await click('JA'); await sleep(100);

if (part === 'keys') {
  const focused = () => page.run(`(() => { const e = document.activeElement; return e === document.body ? '' : (e.getAttribute('aria-label') ?? e.closest('label')?.textContent ?? '') + '|' + e.tagName + '|' + (e.type ?? '') + '|' + (e.textContent || ''); })()`);
  for (const [w, lang] of [[1440, 'JA'], [390, 'EN']]) {
    await page.size(w, 844); await page.open('http://localhost:4417/'); await click(lang); if (sample) await choose(sample); await sleep(100); await page.run('document.activeElement.blur()');
    if (w < 768) await page.run(`document.querySelector('button[aria-expanded]').click()`);
    const reached = [];
    for (let i = 0; i < 60; i += 1) { await key('Tab', 9); const now = await focused(); if (now === '' || (reached.length && now === reached[0])) break; reached.push(now); }
    const all = await page.run(`[...document.querySelectorAll('button, input, select')].filter((e) => e.getBoundingClientRect().width > 0 && !e.disabled).length`);
    console.log(`${w} ${lang}: Tab で ${reached.length} / ${all} 個`); if (w > 768) console.log(reached.map((x) => x.split('|').at(-1) || x.split('|')[0]).join(' → '));
  }
  await page.size(1440, 900); await page.open('http://localhost:4417/'); await click('JA');
  // 「直前へ」の「スクラム」には、読み上げの名前が付いている
  const focus = (name) => page.run(`[...document.querySelectorAll('button:not([aria-label])')].find((b) => b.textContent === ${JSON.stringify(name)}).focus()`);
  await focus('Step ▶'); for (let i = 0; i < 3; i += 1) { await key('Enter', 13, '\r'); await sleep(450); } console.log('Enter で Step を 3 回:', await history());
  await focus('◀ Step Back'); for (let i = 0; i < 4; i += 1) await key('Enter', 13, '\r'); console.log('Step Back を 4 回:', await history(), '/ 押せなくなっても位置が残る:', await focused());
  await page.run(`document.querySelector('.controls label:has(input[max="100"][step="0.5"]) input').focus()`); for (let i = 0; i < 2; i += 1) await key('ArrowRight', 39); console.log('制御棒を右へ 2 回、直後:', await history()); await sleep(450); console.log('0.45 秒後:', await history(), await page.run('document.activeElement.getAttribute("aria-valuetext")'));
  await focus('スクラム'); await key('Enter', 13, '\r'); console.log('スクラムの後の位置:', await focused());
  console.log('縁取り:', await page.run(`getComputedStyle(document.activeElement).outline`));
}
// 組み替えの欄と「標準と違う値」を、キーボードだけで使う
if (part === 'form') {
  const focused = () => page.run(`(() => { const e = document.activeElement; return e === document.body ? '（どこにも無い）' : e.getAttribute('aria-label') ?? e.closest('label')?.textContent ?? (e.id ? document.querySelector('label[for="' + e.id + '"]')?.textContent : null) ?? e.textContent; })()`);
  const changes = () => page.run(`document.querySelector('.changes').textContent`);
  /** `name` に着くまで Tab を押し、通った所を返す */
  const tabTo = async (name) => { const seen = []; for (let i = 0; i < 60; i += 1) { await key('Tab', 9); const now = await focused(); seen.push(now); if (now === name) return seen; } throw new Error(`着かない: ${name}（${seen.join(' → ')}）`); };
  const enter = async () => { await key('Enter', 13, '\r'); await sleep(500); };
  await choose('rod-out-1'); await page.run('document.activeElement.blur()');
  await tabTo('Step ▶'); await enter(); await enter();
  await tabTo('組み替え'); await enter();
  const [doppler, decay] = ['ドップラーの係数', '崩壊熱を出す'];
  console.log('組み替えから先:', (await tabTo(doppler)).join(' → '));
  // 欄に Tab で入ると、中の字がすべて選ばれるので、打てば置き換わる
  for (const c of '-1.5') await key(c, 0, c);
  console.log('書いた値:', await page.run('document.activeElement.value'), '/', await changes());
  console.log('その先:', (await tabTo(decay)).join(' → ')); await key(' ', 32, ' '); await sleep(100);
  await page.run(`document.querySelector('.fields input').focus()`); await enter();
  console.log('Enter の後:', await changes(), '/', await history(), '/ いまの位置:', await focused());
  await page.run('document.activeElement.blur()');
  for (const name of ['崩壊熱を戻して始めから', 'ドップラーの係数を戻して始めから']) { await tabTo(name); await enter(); console.log(`${name}:`, await changes(), '/ いまの位置:', await focused()); }
  await key('Tab', 9); console.log('次の Tab:', await focused());
}
// wave は、波形を大きくして、run と同じことをする
if (part === 'wave') { if (sample) await choose(sample); await click('波形'); await click(process.argv[3] ?? '出力と反応度'); await page.run(`document.querySelector('[role=group][aria-label="横軸の長さ"]').children[${process.argv[4] ?? 0}].click()`); }
// 組み替える前を、10 分ずつ 4 時間動かしておく。同じ時刻の値は、区間の途中から計算し直すことになる
const rebuild = async () => {
  await choose('rod-out-1'); await click('10 分'); for (let i = 0; i < 24; i += 1) { await click('Step ▶'); await sleep(700); }
  await click('組み替え'); await page.run(`(() => { const e = document.querySelector('.fields input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '-1'); e.dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(50);
  await click('この値で、始めからやり直す'); await click('前と後'); await sleep(100);
  console.log('比べ方:', await page.run(`document.querySelector('.values [aria-label="比べ方"] [aria-pressed=true]').textContent`));
};
const until = async (ready) => { for (let i = 0; i < 600; i += 1) { if (await page.run(ready)) return; await sleep(50); } throw new Error('終わりません'); };
if (part === 'slow') {
  await choose('xenon-pit-1'); await click('波形'); await click('キセノン'); await click('2 日');
  const time = async (name) => { const from = await history(); const start = Date.now(); await click(name); await sleep(30); await until(`!document.querySelector('.controls button').textContent.startsWith('■') && document.querySelector('.controls input[aria-valuetext*=" / "]').getAttribute('aria-valuetext') !== ${JSON.stringify(from)}`); return `${from} → ${await history()}: ${Date.now() - start} ms`; };
  for (let i = 0; i < 5; i += 1) console.log('次のできごとまで', await time('次のできごとまで'));
  await click('1 時間'); for (let i = 0; i < 3; i += 1) { console.log('1 時間の Step', await time('Step ▶')); await sleep(500); }
}
if (part === 'run' || part === 'wave' || part === 'compare' || part === 'slow') for (const speed of part === 'compare' ? process.argv.slice(3) : ['1 倍', '10', '100', '1000']) {
  if (part === 'compare') await rebuild(); else if (part !== 'slow') await choose(sample ?? 'rod-out-1');
  // 起動の実験は、臨界のできごとで止まる。測っている間は止めない
  if (sample?.startsWith('startup')) await page.run(`(() => { const e = [...document.querySelectorAll('.controls label')].find((x) => x.textContent.trim() === 'できごとで止める').querySelector('input'); if (e.checked) e.click(); })()`);
  await click(speed); await click('▶ Run');
  if (part === 'run' && process.argv[3] === 'help') await page.run(`void (document.querySelector('dialog') ?? document.querySelector('header button[aria-haspopup=dialog]').click())`);
  await sleep(300);
  const r = await page.run(`new Promise((ok) => { const gaps = []; let before = performance.now(); const start = before; const long = []; const o = new PerformanceObserver((l) => long.push(...l.getEntries().map((e) => e.duration))); o.observe({ entryTypes: ['longtask'] }); const f = (now) => { gaps.push(performance.now() - before); before = performance.now(); if (before - start < 8000) requestAnimationFrame(f); else { gaps.sort((a, b) => a - b); ok({ frames: gaps.length, median: gaps[gaps.length >> 1], p99: gaps[Math.floor(gaps.length * 0.99)], max: gaps.at(-1), long }); } }; requestAnimationFrame(f); })`);
  console.log(`${speed}: 8 秒で ${r.frames} 回、間隔の中央値 ${r.median.toFixed(1)} ms、99% ${r.p99.toFixed(1)}、最大 ${r.max.toFixed(1)}、50 ms を超えた仕事 ${r.long.length} 回 ${r.long.join(' ')}`, await history());
  await click('⏸ Pause'); if (part === 'compare') { await sleep(100); console.log(await page.run(`document.querySelector('.compare thead').innerText + ' ' + document.querySelectorAll('.compare tbody tr')[1].innerText`)); }
}
if (part === 'back') {
  await rebuild(); await click('1 分'); for (let i = 0; i < 10; i += 1) { await click('Step ▶'); await sleep(700); }
  // 押してから、表の時刻が履歴の時刻に追いつくまで。その間の、描画の間隔の最大と、50 ms を超えた仕事
  const back = () => page.run(`new Promise((ok) => { const long = []; const o = new PerformanceObserver((l) => long.push(...l.getEntries().map((e) => Math.round(e.duration)))); o.observe({ entryTypes: ['longtask'] }); const start = performance.now(); let [before, most] = [start, 0]; [...document.querySelectorAll('button')].find((b) => b.textContent === '◀ Step Back').click(); const f = () => { const now = performance.now(); most = Math.max(most, now - before); before = now; const at = document.querySelector('.controls input[aria-valuetext*=" / "]').getAttribute('aria-valuetext').split('、')[0]; if (document.querySelector('.compare thead').innerText.includes('後 ' + at) || now - start > 5000) setTimeout(() => ok({ at, time: Math.round(now - start), most: Math.round(most), long }), 100); else requestAnimationFrame(f); }; requestAnimationFrame(f); })`);
  for (let i = 0; i < 9; i += 1) { console.log(JSON.stringify(await back())); await sleep(300); }
}
if (part === 'step') {
  // 押してから記録が進むまでと、「止める」が出たか
  const measure = (name, ready) => page.run(`new Promise((ok) => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent === ${JSON.stringify(name)}); const h = document.querySelector('.controls input[aria-valuetext*=" / "]'); const from = h.value; const t = performance.now(); let end = false; b.click(); const f = () => { end ||= document.querySelector('.controls button').textContent.startsWith('■'); if (${ready}) ok([Math.round(performance.now() - t), end]); else requestAnimationFrame(f); }; requestAnimationFrame(f); })`);
  for (const id of ['steady-1', 'pump-stop-1']) { await choose(id); await click('10 分'); const times = []; for (let i = 0; i < 12; i += 1) { times.push(await measure('Step ▶', 'h.value !== from')); await sleep(420); } console.log(`${id} 10 分の Step: [ミリ秒, 「止める」が出たか]`, JSON.stringify(times)); }
  await choose('steady-1'); await page.run('window.seen = false'); const next = [];
  for (let i = 0; i < 5; i += 1) next.push(await measure('次のできごとまで', `document.querySelector('.story [role=status]').textContent !== '' && performance.now() - t > 50`)); console.log('次のできごとまで（1 時間）:', JSON.stringify(next), await history());
}
console.log('間違い', page.errors); await page.close();
