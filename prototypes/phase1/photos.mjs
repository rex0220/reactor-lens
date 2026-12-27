// README の写真を撮る（設計書 5.13、付録 C.12）。言語ごとに 2 枚。どちらも「制御棒を少し抜く」で、案内の手順に出る場面。
// 使い方: npm run build && npx vite preview --port 4417 を動かしてから、node photos.mjs [写真を置く場所（無ければ docs/images）]
import { fileURLToPath } from 'node:url';
import { launch } from './chrome.mjs';
const to = process.argv[2] ?? fileURLToPath(new URL('../../docs/images', import.meta.url));
const NAMES = {
  ja: { step: 'Step', next: '次のできごとまで', second: '1 秒', minute: '1 分', wave: '波形', ten: '10 分' },
  en: { step: 'Step', next: 'Next event', second: '1 s', minute: '1 min', wave: 'Waveform', ten: '10 min' },
};
const help = `const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const bare = (e) => e.textContent.replace(/[▶⏸■◀]/g, '').trim();
// 「10 分」は、1 区間と、波形の横軸の両方にある。後のほうが、横軸
const press = async (name, last = false) => { const all = [...document.querySelectorAll('button')].filter((e) => bare(e) === name && e.getBoundingClientRect().width > 0); if (all.length === 0) throw new Error('無い: ' + name); (last ? all.at(-1) : all[0]).click(); await wait(80); };
const choose = async (id) => { const s = document.querySelector('select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, id); s.dispatchEvent(new Event('change', { bubbles: true })); await wait(80); };`;
const page = await launch();
const act = (code) => page.run(`(async () => { ${help} ${code} await wait(1200); })()`);
await page.size(1400, 880);
for (const [lang, n] of Object.entries(NAMES)) {
  await page.open('http://localhost:4417/');
  await act(`document.querySelector('button[lang=${lang}]').click(); await wait(80); await choose('rod-out-1'); await press('${n.next}'); await press('${n.second}'); for (let i = 0; i < 6; i += 1) await press('${n.step}');`);
  await page.shot(`${to}/peak-${lang}.png`);
  await act(`await press('${n.minute}'); for (let i = 0; i < 10; i += 1) await press('${n.step}'); await press('${n.wave}'); await press('${n.ten}', true);`);
  await page.shot(`${to}/settled-${lang}.png`);
}
if (page.errors.length > 0) console.log(page.errors); await page.close();
