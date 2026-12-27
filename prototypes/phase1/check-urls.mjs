// 公開した共有 URL の一覧（tests/urls/）を、本物の Chrome で、すべて開く（SHR-01・TST-04、設計書 5.15、付録 C.13）。
// 知らせが出ないこと、開いた履歴の件数、アドレスが書き換わらないこと、`Step Back` で 1 つ戻れること、画面に NaN が無いことを見る。
// 使い方: SITE=http://localhost:4417/reactor-lens/ node check-urls.mjs [一覧のファイル]。公開した後は、SITE に公開した場所を書く。
import { readdirSync, readFileSync } from 'node:fs';
import { launch } from './chrome.mjs';
const SITE = process.env.SITE ?? 'http://localhost:4417/';
const place = new URL('../../tests/urls/', import.meta.url);
const page = await launch(); await page.size(1280, 800); let bad = 0;
for (const file of process.argv[2] ? [process.argv[2]] : readdirSync(place)) {
  const lines = readFileSync(new URL(file, place), 'utf8').trimEnd().split('\n').slice(1).map((line) => line.split('\t'));
  await page.open('about:blank'); // 同じページの `#` だけを替えると、読み込みの合図が来ない
  await page.open(`${SITE}#${lines[0][0]}`); // 初めの 1 件は、アドレスを開いて読み込む。残りは、開いたまま `#` の後ろを替える
  const wrong = await page.run(`(async () => {
    const wrong = []; const wait = () => new Promise((ok) => setTimeout(ok, 40));
    const at = () => document.querySelector('.controls input[aria-valuetext*=" / "]').getAttribute('aria-valuetext').split('、')[1] ?? document.querySelector('.controls input[aria-valuetext*=" / "]').getAttribute('aria-valuetext').split(', ')[1];
    for (const [text, cause] of ${JSON.stringify(lines)}) {
      if (location.hash !== '#' + text) location.hash = text;
      await wait();
      const count = cause === 'initial' ? 0 : 1; const alert = document.querySelector('[role=alert]')?.textContent ?? null;
      const found = [alert, at(), location.hash === '#' + text, /NaN|undefined|Infinity/.test(document.body.innerText)];
      if (count) { [...document.querySelectorAll('button')].find((b) => b.textContent === '◀ Step Back').click(); await wait(); }
      found.push(at());
      if (JSON.stringify(found) !== JSON.stringify([null, count + ' / ' + count, true, false, '0 / ' + count])) wrong.push([text.slice(0, 80), cause, ...found]);
    }
    return wrong;
  })()`);
  bad += wrong.length; console.log(`${file}: ${lines.length} 件、だめだったもの ${wrong.length}`, wrong.slice(0, 5));
}
console.log(`${SITE}: 合わせて ${bad} 件、画面の間違い`, page.errors); await page.close();
process.exitCode = bad + page.errors.length === 0 ? 0 : 1;
