// README の写真を撮る（設計書 5.13・6.11、付録 C.12・C.19・C.26・C.32）。言語ごとに 5 枚。初めの 2 枚は「制御棒を少し抜く」で、案内の手順に出る場面。3 枚目は「止めた後のキセノン」で、案内の見どころのとおりに進めた場面。4 枚目は、起動の「臨界を越える」で、1 時間後まで進めた場面。5 枚目は、沸騰水型の「圧力の調整を止める」で、スクラムした瞬間。
// 使い方: npm run build && npx vite preview --port 4417 を動かしてから、node photos.mjs [写真を置く場所（無ければ docs/images）]
import { fileURLToPath } from 'node:url';
import { launch } from './chrome.mjs';
const to = process.argv[2] ?? fileURLToPath(new URL('../../docs/images', import.meta.url));
const NAMES = {
  ja: { step: 'Step', next: '次のできごとまで', second: '1 秒', minute: '1 分', plant: '系統図', wave: '波形', ten: '10 分', hour: '1 時間', xenon: 'キセノン', days: '2 日' },
  en: { step: 'Step', next: 'Next event', second: '1 s', minute: '1 min', plant: 'Plant', wave: 'Waveform', ten: '10 min', hour: '1 h', xenon: 'Xenon', days: '2 days' },
};
/** 「止めた後のキセノン」で、`Step` を 1 時間で押す回数。24 時間まで進む。谷に入るときと出るときにも止まるので、2 回多い */
const HOURS = 24 + 2;
/** 「臨界を越える」で、`Step` を 10 分で押す回数。1 時間後まで進む。予定の操作の直前と、臨界に届いたときにも止まるので、2 回多い（案内の見どころと同じ） */
const TENS = 6 + 2;
const help = `const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const bare = (e) => e.textContent.replace(/[▶⏸■◀]/g, '').trim();
// 「10 分」は、1 区間と、波形の横軸の両方にある。後のほうが、横軸
const press = async (name, last = false) => { const all = [...document.querySelectorAll('button')].filter((e) => bare(e) === name && e.getBoundingClientRect().width > 0); if (all.length === 0) throw new Error('無い: ' + name); (last ? all.at(-1) : all[0]).click(); await wait(80); };
// 1 回ずつ、記録が増えるまで待つ。長い区間の計算中に押しても、効かない
const count = () => [...document.querySelectorAll('span, output, b, p, div')].map((e) => e.textContent.trim()).find((t) => /^[0-9,]+ \\/ [0-9,]+$/.test(t));
const steps = async (name, times) => { for (let i = 0; i < times; i += 1) { const before = count(); await press(name); while (count() === before) await wait(20); } };
const choose = async (id) => { const s = document.querySelector('select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, id); s.dispatchEvent(new Event('change', { bubbles: true })); await wait(80); };`;
const page = await launch();
const act = (code) => page.run(`(async () => { ${help} ${code} await wait(1200); })()`);
await page.size(1400, 880);
for (const [lang, n] of Object.entries(NAMES)) {
  await page.open('http://localhost:4417/');
  await act(`document.querySelector('button[lang=${lang}]').click(); await wait(80); await choose('rod-out-1'); await press('${n.next}'); await press('${n.second}'); await steps('${n.step}', 6);`);
  await page.shot(`${to}/peak-${lang}.png`);
  await act(`await press('${n.minute}'); await steps('${n.step}', 10); await press('${n.wave}'); await press('${n.ten}', true);`);
  await page.shot(`${to}/settled-${lang}.png`);
  await act(`await choose('xenon-pit-1'); await press('${n.ten}'); await steps('${n.step}', 2); await press('${n.xenon}'); await press('${n.days}'); await press('${n.hour}'); await steps('${n.step}', ${HOURS});`);
  await page.shot(`${to}/pit-${lang}.png`);
  // 起動の実験を選ぶと、波形の組と横軸は、起動のもの（「起動」、1 時間）に替わる
  await act(`await choose('startup-critical-1'); await press('${n.ten}'); await steps('${n.step}', ${TENS});`);
  await page.shot(`${to}/startup-${lang}.png`);
  // 見え方は、実験を選び直しても残るので、図と横軸を、初めのものに戻す
  await act(`await press('${n.minute}', true); await press('${n.plant}'); await press('${n.second}'); await choose('bwr-valve-1'); await steps('${n.next}', 2);`);
  await page.shot(`${to}/bwr-${lang}.png`);
}
if (page.errors.length > 0) console.log(page.errors); await page.close();
