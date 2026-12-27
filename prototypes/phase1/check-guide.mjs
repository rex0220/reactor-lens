// 使い方の案内の「はじめに」の手順を、本物の Chrome で、書いてあるとおりに押して通す（HLP-04、設計書 5.13、付録 C.12）。2 つの言語で行う。
// 押すものは、案内の文の [名前] から読む。結果の数も、案内の文から読んで、画面にあるかを見る。画面に出ない数は、並べて出す。
// 使い方: npm run build && npx vite preview --port 4417 を動かしてから、node check-guide.mjs [ja / en]
// 公開する形で確かめるときは、SITE=http://localhost:4417/reactor-lens/ を付ける。公開した後は、公開した場所を書く。
import { launch } from './chrome.mjs';
const SITE = process.env.SITE ?? 'http://localhost:4417/';
const page = await launch(); let bad = 0;
const help = `const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const seen = (e) => e.getBoundingClientRect().width > 0;
const bare = (e) => e.textContent.replace(/[▶⏸■◀]/g, '').trim();
const button = (name) => { const b = [...document.querySelectorAll('button')].filter((e) => bare(e) === name && seen(e)); if (b.length === 0) throw new Error('押すものが無い: ' + name); return b[0]; };
const press = async (name, ms = 400) => { const b = button(name); if (b.disabled || b.getAttribute('aria-disabled') === 'true') throw new Error('押せない: ' + name); b.click(); await wait(ms); };
const text = () => [...document.querySelectorAll('.figure, .story, .meters, .values, .changes, main, body')].at(-1).innerText;
const now = () => document.querySelector('.controls input[aria-valuetext*=" / "]').getAttribute('aria-valuetext');
const story = () => document.querySelector('.story').innerText.replace(/\\n+/g, ' / ');`;
const act = (code) => page.run(`(async () => { ${help} ${code} })()`);
for (const lang of process.argv[2] ? [process.argv[2]] : ['ja', 'en']) {
  await page.size(1280, 800); await page.open(SITE); await act(`document.querySelector('button[lang=${lang}]').click(); await wait(100);`);
  const steps = await act(`document.querySelector('header button[aria-haspopup=dialog]').click(); await wait(100); const list = [...document.querySelectorAll('dialog ol li')].map((li) => { const [action, result] = li.querySelectorAll('p'); const names = (p) => [...p.querySelectorAll('strong')].map((s) => s.textContent); return { action: action.textContent, names: names(action), shown: names(result), result: result.textContent, numbers: result.textContent.match(/[−+]?[\\d,.]*\\d(?: ?(?:%|MWt|℃|pcm))?/g) ?? [] }; }); [...document.querySelectorAll('dialog button')].at(-1).click(); await wait(100); return list;`);
  const go = {
    0: ([sample]) => `const s = document.querySelector('select'); const o = [...s.options].find((e) => e.textContent === ${JSON.stringify(lang === 'ja' ? steps[0].names[1] : steps[0].names[0])}); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, o.value); s.dispatchEvent(new Event('change', { bubbles: true })); await wait(400);`,
    1: ([next]) => `await press(${JSON.stringify(next)}, 900);`,
    2: (names) => { const [length, step] = lang === 'ja' ? names.slice(1) : [names[0], names[2]]; return `await press(${JSON.stringify(length)}); await press(${JSON.stringify(step)}, 900);`; },
    3: ([step]) => `for (let i = 0; i < 5; i += 1) await press(${JSON.stringify(step)}, 700);`,
    4: ([back]) => `await press(${JSON.stringify(back)});`,
    5: (names) => { const [figure, speed, run, pause] = lang === 'ja' ? [names[0], ...names.slice(2)] : [names[0], names[1], names[3], names[4]]; return `await press(${JSON.stringify(figure)}); await press(${JSON.stringify(speed)}); const from = performance.now(); await press(${JSON.stringify(run)}, 0); while (!/^[1-9] (?:分|min)/.test(now())) { if (performance.now() - from > 20000) throw new Error('1 分に着かない: ' + now()); await wait(20); } await press(${JSON.stringify(pause)}, 900);`; },
    // 結果の文にある、波形の選び方も押す。始めから 10 分までの線が出て、山の時刻が、手順 4 の文と同じか（1G-01）
    6: (names, shown) => { const [length, step] = lang === 'ja' ? names.slice(1) : [names[0], names[2]]; const [wave, kind, span] = shown; return `await press(${JSON.stringify(length)}); await press(${JSON.stringify(step)}, 1200); await press(${JSON.stringify(wave)}); await press(${JSON.stringify(kind)}); [...document.querySelectorAll('.figure button')].filter((e) => bare(e) === ${JSON.stringify(span)} && seen(e))[0].click(); await wait(400);
      const drawing = [...document.querySelectorAll('.figure svg')].find((e) => e.querySelector('[data-line=power]') && seen(e)); const spots = [...drawing.querySelector('[data-line=power]').getAttribute('d').matchAll(/([\\d.]+) ([\\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]); const top = spots.reduce((a, b) => (b[1] < a[1] ? b : a)); const at = ((top[0] - spots[0][0]) / (spots.at(-1)[0] - spots[0][0])) * 600; const times = [...drawing.querySelectorAll('[data-part=time]')].map((e) => e.textContent);
      window.wave = '波形は ' + times[0] + '〜' + times.at(-1) + '、山は ' + at.toFixed(1) + ' 秒'; if (times[0] !== '0:00' || times.at(-1) !== '10:00' || Math.abs(at - 15.7) > 0.5) throw new Error('波形に、上がって戻るまでが出ない: ' + window.wave);`; },
    7: (names) => { const [tab, doppler, moderator, apply] = names; return `await press(${JSON.stringify(tab)}); for (const name of ${JSON.stringify([doppler, moderator])}) { const l = [...document.querySelectorAll('label')].find((e) => e.textContent.trim().startsWith(name)); const i = l.control ?? document.getElementById(l.htmlFor); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '0'); i.dispatchEvent(new Event('input', { bubbles: true })); await wait(50); } await press(${JSON.stringify(apply)}, 600);`; },
    8: ([next]) => `await press(${JSON.stringify(next)}, 1200); await press(${JSON.stringify(next)}, 1500);`,
    9: ([compare]) => `await press(${JSON.stringify(compare)}, 900);`,
  };
  for (const [i, { action, names, shown, result, numbers }] of steps.entries()) {
    let state;
    try { state = await act(`${go[i](names, shown)} return { now: now(), story: story(), all: document.body.innerText, wave: window.wave };`); } catch (error) { bad += 1; console.log(`${lang} ${i + 1} ✗ ${error.message.split('\\n')[0]}`); break; }
    const missing = numbers.filter((n) => !state.all.includes(n));
    console.log(`\n${lang} ${i + 1}. ${action}\n   → ${state.now} ｜ ${state.story.slice(0, 330)}${i === 6 ? ` ｜ ${state.wave}` : ''}\n   案内: ${result}${missing.length ? `\n   画面に無い数: ${missing.join('、')}` : ''}`);
  }
}
if (page.errors.length > 0) { bad += 1; console.log(page.errors); }
console.log(`\n通せなかった手順と、画面の間違い: ${bad}`); await page.close();
