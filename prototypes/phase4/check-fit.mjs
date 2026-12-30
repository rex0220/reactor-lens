// 起動の計測の字と、波形の目盛りの字が、窓 38 通りに入るかを、いまの画面に字だけを差し込んで測る（設計書 8.8、8.13 の 3 の初め）。使い捨て
// 使い方: npm run build && npx vite preview --port 4417 を動かしてから、node check-fit.mjs [文字の大きさ（%）]
import { launch } from '../phase1/chrome.mjs';
const SIZES = [[1920,1080],[1680,1050],[1440,900],[1366,768],[1366,650],[1280,800],[1280,720],[1280,600],[1200,600],[1199,680],[1180,820],[1024,768],[1024,680],[900,700],[820,1180],[768,1024],[768,680],[767,544],[767,543],[844,390],[740,360],[667,375],[640,360],[568,320],[480,544],[480,543],[480,320],[479,544],[430,932],[390,844],[390,667],[390,544],[360,740],[320,568],[320,544],[390,500],[360,480],[320,480]];
const percent = Number(process.argv[2] ?? 100);
// 欄の順: 熱出力、発電、反応度、燃料、圧力、中性子の倍率。null は、いまの字のまま。[名前, 値, 添える字]
const WORDS = {
  ja: {
    いま: Array(6).fill([null, null, null]),
    始め: [[null, '2.32 W', '7.7×10⁻⁸%、核分裂 7.7×10⁻⁸%、崩壊熱 0.163 W'], [null, '0 MWe', '定格の 0.0%'], [null, '−2,581.4 pcm', 'ほぼ落ち着いた'], [null, '292 ℃', '1 次系の平均 291.7 ℃'], [null, null, null], ['中性子の倍率', '1.00 倍', '源と釣り合うのは 1.00 倍']],
    臨界の後: [[null, '180 kW', '0.0060%、核分裂 0.0060%、崩壊熱 12.6 kW'], [null, '0 MWe', '定格の 0.0%'], [null, '+45.2 pcm', 'いまの増え方で、10 倍まで 59 分 59 秒'], [null, '292 ℃', '1 次系の平均 291.7 ℃'], [null, null, null], ['中性子の倍率', '79,800 倍', '釣り合う量は無い']],
    熱の後: [[null, '65.0 MWt', '2.2%、核分裂 2.2%、崩壊熱 4.55 MWt'], [null, '0 MWe', '定格の 0.0%'], [null, '+13.1 pcm', 'いまの増え方で、10 倍まで 23.9 時間'], [null, '300 ℃', '1 次系の平均 292.6 ℃'], [null, null, null], ['中性子の倍率', '2,840 万倍', '始めを 1 とする']],
  },
  en: {
    いま: Array(6).fill([null, null, null]),
    始め: [[null, '2.32 W', '7.7×10⁻⁸%, fission 7.7×10⁻⁸%, decay 0.163 W'], [null, '0 MWe', '0.0% of rated'], [null, '−2,581.4 pcm', 'almost settled'], [null, '292 ℃', 'primary mean 291.7 ℃'], [null, null, null], ['Neutron multiple', '1.00 times', 'the source balances at 1.00 times']],
    臨界の後: [[null, '180 kW', '0.0060%, fission 0.0060%, decay 12.6 kW'], [null, '0 MWe', '0.0% of rated'], [null, '+45.2 pcm', 'at this pace, 10 times in 59 min 59 s'], [null, '292 ℃', 'primary mean 291.7 ℃'], [null, null, null], ['Neutron multiple', '79,800 times', 'no balance with the source']],
    熱の後: [[null, '65.0 MWt', '2.2%, fission 2.2%, decay 4.55 MWt'], [null, '0 MWe', '0.0% of rated'], [null, '+13.1 pcm', 'at this pace, 10 times in 23.9 h'], [null, '300 ℃', 'primary mean 292.6 ℃'], [null, null, null], ['Neutron multiple', '28.4 million times', 'start = 1']],
  },
};
const page = await launch({ text: (16 * percent) / 100 });
await page.size(1280, 800); await page.open(process.env.ADDRESS ?? 'http://localhost:4417/');
await page.run(`window.words = ${JSON.stringify(WORDS)}; window.keep = null;
window.fit = async (lang, key) => {
  const wait = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
  const cells = [...document.querySelectorAll('.meters > div')];
  keep ??= {}; keep[lang] ??= cells.map((c) => [...c.children].map((e) => e.textContent));
  cells.forEach((c, i) => [...c.children].forEach((e, k) => { const t = words[lang][key][i][k] ?? keep[lang][i][k]; if (e.firstChild.nodeValue !== t) e.firstChild.nodeValue = t; }));
  await wait(); await wait();
  const lines = cells.map((c) => { const n = c.querySelector('.meter-note'); return Math.round(n.getBoundingClientRect().height / parseFloat(getComputedStyle(n).lineHeight)); });
  const cut = cells.flatMap((c) => [...c.children].filter((e) => e.getBoundingClientRect().width > 0 && (e.scrollWidth > e.clientWidth + 1)).map((e) => e.textContent + ' ' + (e.scrollWidth - e.clientWidth)));
  const box = (s) => document.querySelector(s)?.getBoundingClientRect() ?? { height: 0, width: 0 };
  return { lines: lines.join(''), panel: Math.round(box('.meters-panel').height), figure: Math.round(box('.figure .absolute').height), mini: Math.round(box('.minis > section').height), values: Math.round(box('.values').height), page: document.documentElement.scrollHeight, cut };
};`);
let bad = 0;
for (const [w, h] of SIZES) {
  await page.size(w, h);
  const out = [];
  for (const lang of ['ja', 'en']) {
    await page.run(`document.querySelector('button[lang=${lang}]').click()`);
    const now = {};
    for (const key of Object.keys(WORDS.ja)) now[key] = await page.run(`fit('${lang}', '${key}')`);
    // 言語を替える前に、字を元に戻す
    await page.run(`fit('${lang}', 'いま')`);
    const base = now['いま'];
    out.push(`${lang} いま ${base.lines}/${base.panel}` + Object.entries(now).slice(1).map(([key, v]) => { bad += v.cut.length; return ` | ${key} ${v.lines}/${v.panel}${v.figure !== base.figure ? ` 図 ${v.figure - base.figure}` : ''}${v.mini !== base.mini ? ` 小 ${v.mini - base.mini}` : ''}${v.values !== base.values ? ` 値 ${v.values - base.values}` : ''}${v.page !== base.page ? ` ページ ${v.page - base.page}` : ''}${v.cut.length ? ` 切れる「${v.cut.join('」「')}」` : ''}`; }).join(''));
  }
  console.log(`${w}×${h}\n  ${out.join('\n  ')}`);
}
// 目盛りの字の幅。図の字は 12 ピクセルなので、文字の大きさに対する比で出す
console.log(await page.run(`(() => { const svg = document.querySelector('.figure svg') ?? document.querySelector('svg'); const t = document.createElementNS('http://www.w3.org/2000/svg', 'text'); t.setAttribute('font-size', '100'); svg.append(t); const out = {}; for (const s of ['10⁻⁸', '10⁻¹⁰', '0.0001', '0.001', '1,000', '−2,500', '100', '⁻', '⁸', '0']) { t.textContent = s; out[s] = +(t.getBBox().width / 100).toFixed(2); } t.remove(); return JSON.stringify(out); })()`));
console.log(`文字 ${percent}%: 切れる字 ${bad}`, page.errors); await page.close();
