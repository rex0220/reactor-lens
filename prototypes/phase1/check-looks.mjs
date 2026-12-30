// 使い方の案内の、加圧水型のキセノンとホウ素の 3 つ、起動の 2 つと、沸騰水型の 4 つの実験の見どころを、本物の Chrome で、書いてあるとおりに押して通す（HLP-04〜07、設計書の付録 B.13 の 2G-02、付録 C.26・C.32）。2 つの言語で行う。
// 押すボタンと順は、案内の文の [名前] と「2 回・twice」、起動では「4 回・4 times」から読む。書いていない区間は使わない。見どころの数が、進めた間の画面に出たかを見て、出なかった数を並べる。
// 使い方: npm run build && npx vite preview --port 4417 を動かしてから、node check-looks.mjs [ja / en]。公開した場所で確かめるときは、SITE=… を付ける。
import { launch } from './chrome.mjs';
const SITE = process.env.SITE ?? 'http://localhost:4417/';
const page = await launch();
let bad = 0;
const help = `const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const seen = (e) => e.getBoundingClientRect().width > 0;
const bare = (e) => e.textContent.replace(/[▶⏸■◀]/g, '').trim();
const all = () => document.body.innerText + '\\n' + [...document.querySelectorAll('svg text')].map((e) => e.textContent).join('\\n');
const now = () => document.querySelector('.controls input[aria-valuetext*=" / "]').getAttribute('aria-valuetext');
/** 名前のボタン。同じ名前が 2 か所にあれば（「10 分」は、区間と横軸）、枠の中のものを選ぶ */
const button = (name, place) => { const b = [...document.querySelectorAll(place + ' button')].filter((e) => bare(e) === name && seen(e)); if (b.length !== 1) throw new Error('押すものが ' + b.length + ' 個: ' + name); return b[0]; };
const press = async (name, place = '') => { const b = button(name, place); if (b.disabled || b.getAttribute('aria-disabled') === 'true') throw new Error('押せない: ' + name); b.click(); await wait(60); };
/** 記録が 1 つ増え、押せるようになるまで待つ */
const step = async (name) => { const before = now(); await press(name, '.controls'); const from = performance.now(); while (now() === before || button(name, '.controls').getAttribute('aria-disabled') === 'true') { if (performance.now() - from > 60000) throw new Error('進まない: ' + before); await wait(30); } await wait(400); };
/** 実験を選ぶ。同じ名前が両方の炉型にあるので（「定格運転」）、何番目の組かも見る */
const choose = async (type, name) => { const s = document.querySelector('select'); const o = [...s.querySelectorAll('optgroup')[type].children].find((e) => e.textContent === name); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, o.value); s.dispatchEvent(new Event('change', { bubbles: true })); await wait(400); };`;
const act = (code) => page.run(`(async () => { ${help} ${code} })()`);
for (const lang of process.argv[2] ? [process.argv[2]] : ['ja', 'en']) {
  await page.size(1440, 900);
  await page.open(SITE);
  await act(`document.querySelector('button[lang=${lang}]').click(); await wait(100);`);
  const rows = await act(`document.querySelector('header button[aria-haspopup=dialog]').click(); await wait(100);
    const row = [...document.querySelectorAll('dialog dt')].map((dt) => ({ name: dt.textContent, parts: [':scope > :not(p), :scope', 'p'].map((part, i) => { const dd = dt.nextElementSibling.cloneNode(true); if (i === 0) dd.querySelector('p')?.remove(); const e = i === 0 ? dd : dd.querySelector('p'); return { text: e?.textContent ?? '', names: [...(e?.querySelectorAll('strong') ?? [])].map((s) => s.textContent) }; }) }));
    [...document.querySelectorAll('dialog button')].at(-1).click(); await wait(100); return row;`);
  const names = lang === 'ja' ? { step: 'Step', ten: '10 分', hour: '1 時間', minute: '1 分', twice: /2 回/, figure: '波形', xenon: 'キセノン' } : { step: 'Step', ten: '10 min', hour: '1 h', minute: '1 min', twice: /twice/, figure: 'Waveform', xenon: 'Xenon' };
  for (const { name, parts } of rows.slice(4, 7)) {
    const [how, look] = parts;
    const numbers = look.text.match(/[−+]?\d[\d,.]*(?: ?(?:%|℃|pcm))/g) ?? [];
    await act(`await choose(0, ${JSON.stringify(name)});`);
    // 案内に区間が書いてある実験では、それだけを使う。書いていない実験（ホウ素を薄める）は、1 分ずつ進める
    const hasTen = how.names.includes(names.ten) && names.twice.test(how.text);
    const hasHour = how.names.includes(names.hour);
    const told = [...(hasTen ? [[names.ten, 2]] : []), ...(hasHour ? [[names.hour, 30]] : [])];
    const lengths = told.length > 0 ? told : [[names.minute, 11]];
    let result;
    try {
      result = await act(`${how.names.includes(names.xenon) ? `await press(${JSON.stringify(names.figure)}); await press(${JSON.stringify(names.xenon)});` : ''} const texts = [all()]; const times = []; const record = () => { texts.push(all()); times.push(now().split(' / ')[0]); };
        for (const [length, most] of ${JSON.stringify(lengths)}) { await press(length, '.controls'); for (let i = 0; i < most && !/^(?:1 日|1 d|24)/.test(now()); i += 1) { await step(${JSON.stringify(names.step)}); record(); } }
        return { texts, times };`);
    } catch (error) { bad += 1; console.log(`${lang} ${name} ✗ ${String(error.message).split('\n')[0]}`); continue; }
    // 画面の pcm は小数 1 桁なので、整数に丸めて比べる
    const whole = (text) => text.replace(/([−+]?)(\d[\d,]*\.\d) pcm/g, (_, sign, value) => `${sign}${Math.round(Number(value.replaceAll(',', ''))).toLocaleString('en-US')} pcm`);
    const missing = numbers.filter((n) => !result.texts.some((t) => t.includes(n) || whole(t).includes(n)));
    console.log(`\n${lang} ${name}\n   押し方${told.length > 0 ? '' : '（区間は書いていない。1 分ずつ進めた）'}: ${how.text}\n   止まった時刻（${result.times.length}）: ${result.times.map((each) => each.replace(/[、,] ?\d+$/, '')).join('、')}\n   見どころの数: ${numbers.join('、')}\n   画面に出なかった数: ${missing.join('、') || '無し'}`);
  }
  // 起動の 2 つ。「次のできごとまで」か「10 分」の `Step` を、案内に書いてある回数だけ押す。「臨界を越える」は、その後、負荷を、書いてある値にして、落ち着くまで進める。2 つの係数を 0 にして、やり直した場合も動かす
  const start = lang === 'ja' ? { next: '次のできごとまで', times: /(\d+) 回押す/, step: 'Step', ten: '10 分', load: '負荷', loads: /\[?負荷\]? を (\d+)% にすると [\d.]+%、(\d+)% に/, apply: 'この値で、始めからやり直す', tab: '組み替え' } : { next: 'Next event', times: /(\d+) times/, step: 'Step', ten: '10 min', load: 'Load', loads: /Load at (\d+)%, and at [\d.]+% with Load at (\d+)%/, apply: 'Restart with these values', tab: 'Rebuild' };
  for (const { name, parts } of rows.slice(7, 9)) {
    const [how, look] = parts;
    const numbers = [...new Set([...how.text.matchAll(/\d[\d.]*%/g), ...look.text.matchAll(/[−+]?\d[\d,.]*(?: ?(?:%|℃|pcm|MPa|万倍|million times))/g), ...look.text.matchAll(/\d\.\d\d(?!\d)/g)].map(([n]) => n.replace(' million times', ' million')))];
    const times = Number(start.times.exec(how.text)?.[1]);
    const isNext = how.names.includes(start.next);
    const loads = start.loads.exec(look.text)?.slice(1) ?? [];
    let result;
    try {
      result = await act(`await choose(0, ${JSON.stringify(name)}); const texts = [all()]; const times = []; const record = () => { texts.push(all()); times.push(now().split(' / ')[0]); };
        const input = (item, value) => { const l = [...document.querySelectorAll('label')].find((e) => seen(e) && e.textContent.trim().startsWith(item)); const i = l.control ?? document.getElementById(l.htmlFor); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, value); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); };
        const run = async (count) => { for (let i = 0; i < count; i += 1) { await step(${JSON.stringify(isNext ? start.next : start.step)}); record(); } };
        ${isNext ? '' : `await press(${JSON.stringify(start.ten)}, '.controls');`} await run(${times});
        for (const load of ${JSON.stringify(loads)}) { input(${JSON.stringify(start.load)}, load); await wait(300); times.push('［' + load + '%］'); await run(12); }
        ${isNext ? '' : `await press(${JSON.stringify(start.tab)}); for (const item of ${JSON.stringify(look.names.filter((each) => /係数|coefficient/.test(each)))}) { input(item, '0'); await wait(50); } await press(${JSON.stringify(start.apply)}); await wait(500); times.push('［係数 0］'); await run(8);`}
        return { texts, times };`);
    } catch (error) { bad += 1; console.log(`${lang} ${name} ✗ ${String(error.message).split('\n')[0]}`); continue; }
    const missing = numbers.filter((n) => !result.texts.some((t) => t.includes(n)));
    console.log(`\n${lang} ${name}\n   押し方（${isNext ? start.next : `${start.ten}の ${start.step}`} を ${times} 回${loads.length > 0 ? `、負荷 ${loads.join('% と ')}%` : ''}）: ${how.text}\n   止まった時刻（${result.times.length}）: ${result.times.map((each) => each.replace(/[、,] ?\d+$/, '')).join('、')}\n   案内の数: ${numbers.join('、')}\n   画面に出なかった数: ${missing.join('、') || '無し'}`);
  }
  // 沸騰水型の 4 つ。1 分の区間で、10 分を過ぎるまで進める（できごとでは止まる）。係数を替えて比べる実験は、案内の「組み替え」のとおりに、−100 と +10 でも動かす
  const words = lang === 'ja' ? { minute: '1 分', step: 'Step', apply: 'この値で、始めからやり直す' } : { minute: '1 min', step: 'Step', apply: 'Restart with these values' };
  for (const { name, parts } of rows.slice(9, 13)) {
    const [how, look] = parts;
    const numbers = [...new Set(look.text.match(/[−+]?\d[\d,.]*(?: ?(?:%|℃|pcm|MPa|秒|s\b))/g) ?? [])];
    let result;
    try {
      result = await act(`await choose(1, ${JSON.stringify(name)}); const texts = [all()]; const times = []; const record = () => { texts.push(all()); times.push(now().split(' / ')[0]); };
        const run = async () => { await press(${JSON.stringify(words.minute)}, '.controls'); for (let i = 0; i < 13; i += 1) { await step(${JSON.stringify(words.step)}); record(); } };
        const set = async (tab, item, value) => { await press(tab); const l = [...document.querySelectorAll('label')].find((e) => e.textContent.trim().startsWith(item)); const i = l.control ?? document.getElementById(l.htmlFor); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, value); i.dispatchEvent(new Event('input', { bubbles: true })); await wait(50); await press(${JSON.stringify(words.apply)}); await wait(500); times.push('［' + item + ' ' + value + '］'); };
        await run(); ${look.names.length === 2 ? `for (const value of ['-100', '10']) { await set(${JSON.stringify(look.names[0])}, ${JSON.stringify(look.names[1])}, value); await run(); }` : ''}
        return { texts, times };`);
    } catch (error) { bad += 1; console.log(`${lang} ${name} ✗ ${String(error.message).split('\n')[0]}`); continue; }
    const missing = numbers.filter((n) => !result.texts.some((t) => t.includes(n)));
    console.log(`\n${lang} ${name}\n   止まった時刻（${result.times.length}）: ${result.times.map((each) => each.replace(/[、,] ?\d+$/, '')).join('、')}\n   見どころの数: ${numbers.join('、')}\n   画面に出なかった数: ${missing.join('、') || '無し'}`);
  }
}
if (page.errors.length > 0) { bad += 1; console.log(page.errors); }
console.log(`\n通せなかった実験と、画面の間違い: ${bad}`);
await page.close();
