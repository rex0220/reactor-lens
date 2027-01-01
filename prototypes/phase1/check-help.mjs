// 使い方の案内を、窓 38 通り、2 つの言語、5 つのタブで調べる（設計書 5.13・10.8、付録 C.12・C.42）。15 の実験の「案内でくわしく」から開いた所も見る。
// 使い方: npm run build && npx vite preview --port 4417 を動かしてから、node check-help.mjs [文字の大きさ（%）] [写真を置く場所]。PART=0/4 のように、窓を組に分けられる
import { launch } from './chrome.mjs';
const SIZES = [[1920,1080],[1680,1050],[1440,900],[1366,768],[1366,650],[1280,800],[1280,720],[1280,600],[1200,600],[1199,680],[1180,820],[1024,768],[1024,680],[900,700],[820,1180],[768,1024],[768,680],[767,544],[767,543],[844,390],[740,360],[667,375],[640,360],[568,320],[480,544],[480,543],[480,320],[479,544],[430,932],[390,844],[390,667],[390,544],[360,740],[320,568],[320,544],[390,500],[360,480],[320,480]];
const percent = Number(process.argv[2] ?? 100);
const shots = process.argv[3];
const [part = 0, parts = 1] = (process.env.PART ?? '0/1').split('/').map(Number);
const probe = `(async () => {
  const out = {}; let count = 0, opened = 0; const add = (what, where) => { (out[what] ??= []).push(where); };
  const rem = ${percent} * 0.16;
  const box = (e) => e.getBoundingClientRect();
  const drawn = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
  for (const lang of ['ja', 'en']) {
    document.querySelector('button[lang=' + lang + ']').click(); await drawn();
    const mark = document.querySelector('header button[aria-haspopup=dialog]');
    if (box(mark).right > innerWidth || box(mark).width < 20) add('? が見えない', lang);
    mark.click(); await drawn();
    const dialog = document.querySelector('dialog');
    const r = box(dialog);
    if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) add('案内が窓からはみ出す', lang);
    if (document.activeElement?.getAttribute('role') !== 'tab') add('フォーカスがタブに無い', lang);
    for (const tab of dialog.querySelectorAll('[role=tab]')) {
      tab.click(); await drawn(); count += 1;
      const at = lang + ' ' + tab.textContent; const panel = dialog.querySelector('[role=tabpanel]'); const frame = dialog.firstElementChild;
      if (panel.scrollTop !== 0) add('頭から出ない', at);
      if (box(panel).height < 8 * rem - 1) add('中身の欄が低い ' + Math.round(box(panel).height), at);
      if (panel.scrollWidth > panel.clientWidth) add('中身が横にはみ出す ' + (panel.scrollWidth - panel.clientWidth), at);
      for (const e of dialog.querySelectorAll('h2, button, a, dt, dd, p, li, strong')) if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline') add('文字が切れる', at + ' ' + e.textContent.slice(0, 20));
      for (const e of dialog.querySelectorAll('h2, button, a')) if (box(e).right > r.right || box(e).left < r.left) add('題かボタンが外', at + ' ' + e.textContent.slice(0, 20));
      // 題・タブ・「閉じる」は、いつも見える。窓が低くて足りなければ、箱ごと送れる
      if (frame.scrollHeight > frame.clientHeight + 1) { if (innerHeight >= 30 * rem) add('箱ごと送る ' + (frame.scrollHeight - frame.clientHeight), at); }
      panel.scrollTop = 1e6; frame.scrollTop = 1e6; await drawn();
      const last = [...panel.querySelectorAll('p, dd, li')].at(-1);
      if (box(last).bottom > box(panel).bottom + 1) add('終わりまで送れない', at);
      if (box([...dialog.querySelectorAll('button')].at(-1)).bottom > innerHeight + 1) add('閉じるが押せない', at);
      frame.scrollTop = 0;
    }
    if (document.documentElement.scrollWidth > innerWidth) add('ページが横にはみ出す', lang);
    dialog.dispatchEvent(new Event('cancel')); await drawn();
    if (document.querySelector('dialog') !== null || document.activeElement !== mark) add('閉じて戻らない', lang);
    // 見どころのボタンから開くと、その実験の行が見える
    const select = document.querySelector('header select');
    for (const id of [...select.options].map((e) => e.value)) {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, id); select.dispatchEvent(new Event('change', { bubbles: true })); await drawn();
      const from = document.querySelector('.story button[aria-haspopup=dialog]'); from.click(); await drawn(); opened += 1;
      const at = lang + ' ' + id; const row = document.querySelector('dialog [data-sample="' + id + '"]'); const name = row.querySelector('dt'); const panel = document.querySelector('dialog [role=tabpanel]');
      if (document.activeElement !== name) add('見どころの行にフォーカスが無い', at);
      if (box(name).top < box(panel).top - 1 || box(name).bottom > Math.min(box(panel).bottom, innerHeight) + 1) add('見どころの行の名前が見えない', at);
      if (Math.abs(box(row).top - box(panel).top) > 1 && panel.scrollTop < panel.scrollHeight - panel.clientHeight - 1) add('見どころの行が上の端に無い', at);
      if (getComputedStyle(row).boxShadow === 'none' || document.querySelectorAll('dialog [data-sample][class*=shadow]').length !== 1) add('見どころの行の印が違う', at);
      if (panel.scrollWidth > panel.clientWidth) add('中身が横にはみ出す', at);
      document.querySelector('dialog').dispatchEvent(new Event('cancel')); await drawn();
      if (document.querySelector('dialog') !== null || document.activeElement !== from) add('見どころのボタンに戻らない', at);
    }
  }
  return { count, opened, header: Math.round(box(document.querySelector('header')).height), out: Object.entries(out).map(([k, v]) => [k, v.length, v.slice(0, 3)]) };
})()`;
const page = await launch({ text: (16 * percent) / 100 }); let total = 0, rows = 0, bad = 0;
for (const [w, h] of SIZES.filter((_, i) => i % parts === part)) {
  await page.size(w, h); await page.open('http://localhost:4417/');
  const { count, opened, header, out } = await page.run(probe); total += count; rows += opened;
  if (out.length > 0) console.log(`${w}×${h} 題名の行 ${header}`);
  for (const [k, n, v] of out) { bad += n; console.log(`   ${k}: ${n} 例 ${v.join(' | ')}`); }
  if (shots) for (const lang of ['ja', 'en']) for (const tab of [0, 4]) {
    await page.run(`(async () => { document.querySelector('button[lang=${lang}]').click(); document.querySelector('header button[aria-haspopup=dialog]').click(); await new Promise((ok) => setTimeout(ok, 50)); document.querySelectorAll('[role=tab]')[${tab}].click(); await new Promise((ok) => setTimeout(ok, 100)); })()`);
    await page.shot(`${shots}/help-${percent}-${w}x${h}-${lang}-${tab}.png`);
    await page.run(`document.querySelector('dialog').dispatchEvent(new Event('cancel'))`);
  }
}
console.log(`文字 ${percent}%: ${total} 通りと、見どころの行 ${rows} 通り、見つかったもの ${bad}`, page.errors); await page.close();
