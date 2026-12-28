// 沸騰水型の系統図の下絵（設計書 7.8、付録 F.9）。製品の部品ではない。使い方: node --import ../phase1/hooks.mjs figure.mjs 出力先の PNG
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { launch } from '../phase1/chrome.mjs';
import { boilingPoint } from '../../src/engine/constants.ts';
import { EXPERIMENTS, heats, plantOf, run, scram, set } from './model.mjs';
import { dashFor, fuelColor, PITCH, waterColor } from '../../src/ui/model/plant.ts';

const theme = readFileSync(new URL('../../src/ui/theme.css', import.meta.url), 'utf8').match(/@theme static \{([\s\S]*?)\n\}/)[1];
export const CORE = { left: 142, top: 190, width: 96, height: 96 };
const RODS = [-32, -16, 0, 16, 32];
/** 泡は 10 × 10 の升に 1 つずつ。大きさで割合を表し、上の段ほど大きい。升からはみ出さないので、重ならない（P63） */
const h = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const N = 10, W = CORE.width / N, MOST = (Math.PI / 4) * 0.98;
export const bubblesFor = (share) => { let rows = Array.from({ length: N }, (_, r) => (1.6 - (1.2 * r) / (N - 1)) * share);
  for (let k = 0; k < 20; k++) { const over = rows.reduce((m, x) => m + Math.max(x - MOST, 0), 0); rows = rows.map((x) => Math.min(x, MOST)); if (over < 1e-12) break; const room = rows.reduce((m, x) => m + (MOST - x), 0); if (room <= 0) break; rows = rows.map((x) => x + ((MOST - x) / room) * Math.min(over, room)); }
  return rows.flatMap((x, r) => Array.from({ length: N }, (_, c) => { const radius = Math.sqrt((x * W * W) / Math.PI), slack = W / 2 - radius, i = r * N + c; return { x: CORE.left + W * (c + 0.5) + (h(i) - 0.5) * 2 * slack, y: CORE.top + W * (r + 0.5) + (h(i + 999) - 0.5) * 2 * slack, r: radius }; })); };

const PLACES = {
  wide: { size: [802, 396], steamIn: 'M190 34V18H302', steam: 'M302 18H504', valve: [432, 18], relief: 'M302 18V54', reliefAt: [302, 42], toTurbine: 'M504 18H544V92', bypass: 'M504 18V232H534', bypassAt: [504, 74], feed: 'M574 258V300H470V150H258',
    exhaust: 'M580 138V206', turbine: 'M544 78L624 56V148L544 126z', shaft: 'M624 102h22', generator: [670, 102], condenser: [536, 206],
    labels: { relief: [302, 72, 'middle'], valve: [432, 50, 'middle'], turbine: [560, 46, 'start'], generator: [670, 146, 'middle'], condenser: [650, 226, 'start'], bypass: [494, 110, 'end'], pump: [344, 262, 'start'] } },
  tall: { size: [518, 682], steamIn: 'M190 34V18H302', steam: 'M302 18H496V474', valve: [496, 96], relief: 'M302 18V54', reliefAt: [302, 42], toTurbine: 'M496 474H402', bypass: 'M496 474V604H404', bypassAt: [496, 544], feed: 'M298 604H216V402H440V150H258',
    exhaust: 'M350 524V578', turbine: 'M402 460L320 438V530L402 508z', shaft: 'M320 484h-32', generator: [264, 484], condenser: [298, 578],
    labels: { relief: [302, 72, 'middle'], valve: [480, 92, 'end'], turbine: [362, 428, 'middle'], generator: [264, 524, 'middle'], condenser: [350, 650, 'middle'], bypass: [484, 548, 'end'], pump: [344, 296, 'start'] } },
};
const LOOP = 'M258 222H316V318H258';
export function draw(shape, s) {
  const p = PLACES[shape]; const { labels: l } = p; const water = waterColor(boilingPoint(s.pressure * 1e6)); const text = 12;
  const pipe = (d, color, width = 8) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linejoin="round"/>`;
  const marks = (d, flow) => { const dash = dashFor(flow); return dash === 0 ? '' : `<path d="${d}" fill="none" stroke="var(--color-ink)" stroke-width="2.6" stroke-dasharray="${dash} ${PITCH - dash}" opacity="0.85"/>`; };
  const word = ([x, y, a], t, strong) => `<text x="${x}" y="${y}" text-anchor="${a}"${strong ? ' font-weight="700" fill="var(--color-ink)"' : ''}>${t}</text>`;
  const pair = ([x, y, a], n, v) => word([x, y, a], n) + word([x, y + text * 1.12, a], v, true);
  const switchValve = ([x, y], open, turn) => `<path d="${open ? 'M-9 -7v14l6 -4.7v-4.6zM9 -7v14l-6 -4.7v-4.6z' : 'M-9 -7v14l18 -14v14zM0 -9v18'}" transform="translate(${x} ${y}) rotate(${turn})" fill="${open ? 'var(--color-changed)' : 'var(--color-metal)'}" stroke="var(--color-ink)"/>`;
  // 開きの分だけ、すき間を空ける弁。110% で全開
  const gate = ([x, y], open, turn) => `<g transform="translate(${x} ${y}) rotate(${turn})"><rect x="-7" y="-11" width="14" height="22" rx="2" fill="var(--color-vessel)" stroke="var(--color-ink)"/><rect x="-5" y="${-9 + 18 * (open / 1.1)}" width="10" height="${18 * (1 - open / 1.1)}" fill="var(--color-changed)"/></g>`;
  const [gx, gy] = p.generator, [cx, cy] = p.condenser; const { left, top, width, height } = CORE; const middle = left + width / 2; const bottom = top + height;
  const isOut = s.turbine === 0;
  return `<svg viewBox="-12 0 ${p.size[0] + 12} ${p.size[1]}" width="${p.size[0] + 12}" height="${p.size[1]}" font-size="${text}" fill="var(--color-muted)">
  ${pipe(p.steamIn + p.steam.replace('M302 18', ''), water)}${pipe(p.relief, water, 5)}${pipe(p.toTurbine, water)}${pipe(p.bypass, water, 5)}${pipe(p.feed, 'var(--color-feed)', 6)}${pipe(LOOP, water, 11)}
  ${marks(p.steamIn, s.steam + s.relief * 0.68)}${marks(p.steam, s.steam)}${marks(p.toTurbine, s.turbine)}${marks(p.bypass, s.steam - s.turbine)}${marks(p.feed, s.steam + s.relief * 0.68)}${marks(p.relief, s.relief * 0.68)}${marks(LOOP, s.flow)}
  <rect x="122" y="34" width="136" height="304" rx="52" fill="var(--color-vessel)" stroke="var(--color-metal)" stroke-width="5"/>
  <path d="M125 118H255V286a49 49 0 0 1 -49 49H174a49 49 0 0 1 -49 -49z" fill="${water}" opacity="0.38"/>
  <path d="M125 118H255" stroke="var(--color-ink)" stroke-width="1.5" stroke-dasharray="5 4" opacity="0.7"/>
  <rect x="${left}" y="${top}" width="${width}" height="${height}" rx="4" fill="${fuelColor(s.fuel + 273.15)}" opacity="${0.3 + 0.7 * Math.min(s.neutron, 1)}"/>
  ${bubblesFor(s.void).map(({ x, y, r }) => `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="${r.toFixed(3)}" fill="#e8f1fb" fill-opacity="0.85"/>`).join('')}
  ${RODS.map((x) => `<rect x="${middle + x - 3}" y="${bottom - height * s.rod}" width="6" height="${height}" rx="2" fill="var(--color-rods)" stroke="var(--color-vessel)" stroke-width="0.8"/>`).join('')}
  <circle cx="316" cy="270" r="19" fill="var(--color-vessel)" stroke="var(--color-ok)" stroke-width="3"/><path d="M306 262h20l-10 17z" fill="var(--color-ok)"/>
  ${switchValve(p.reliefAt, s.relief > 0, 90)}${gate(p.valve, s.valve, shape === 'wide' ? 0 : 90)}${switchValve(p.bypassAt, isOut, 90)}
  <path d="${p.exhaust}" stroke="${water}" stroke-width="12"/><path d="${p.turbine}" fill="var(--color-vessel)" stroke="var(--color-metal)" stroke-width="4"/><path d="${p.shaft}" stroke="var(--color-metal)" stroke-width="6"/>
  <circle cx="${gx}" cy="${gy}" r="24" fill="var(--color-vessel)" stroke="${isOut ? 'var(--color-metal)' : 'var(--color-electric)'}" stroke-width="3"/>
  <rect x="${cx}" y="${cy}" width="104" height="52" rx="6" fill="var(--color-vessel)" stroke="var(--color-metal)" stroke-width="4"/><path d="M${cx + 12} ${cy + 26}c8 -12 16 12 24 0s16 12 24 0s16 12 24 0" fill="none" stroke="var(--color-feed)" stroke-width="4"/>
  ${pair([112, 66, 'end'], '圧力', `${s.pressure.toFixed(3)} MPa`)}${pair([112, 186, 'end'], '泡の割合', `${(s.void * 100).toFixed(1)}%`)}${pair([112, 222, 'end'], '燃料', `${s.fuel.toFixed(0)} ℃`)}${pair([112, 258, 'end'], '核分裂', `${(s.neutron * 100).toFixed(1)}%`)}${pair([112, 318, 'end'], '制御棒', `${(s.rod * 100).toFixed(0)}% 挿入`)}
  ${pair(l.pump, '再循環ポンプ', `流量 ${(s.flow * 100).toFixed(0)}%`)}${word(l.relief, `逃がし弁 ${s.relief > 0 ? `${(s.relief * 100).toFixed(0)}%` : '閉'}`)}${pair(l.valve, 'タービンの弁', `${(s.valve * 100).toFixed(1)}%`)}
  ${word(l.turbine, `タービン ${(s.turbine * 100).toFixed(0)}%`)}${pair(l.generator, '発電', `${(s.turbine * 1000).toFixed(0)} MWe`)}${word(l.condenser, '復水器')}${shape === 'wide' ? pair([l.condenser[0], l.condenser[1] + 14, 'start'], '捨てる熱', `${(s.steam * 3000 - s.turbine * 1000).toFixed(0)} MWt`) : ''}${word(l.bypass, `復水器への弁 ${isOut ? `${(s.steam * 100).toFixed(0)}%` : '閉'}`)}
  </svg>`;
}
/** 図の値は、計算の状態から取る（3RB-05）。定格、流量 60% で落ち着いた所、スクラムの 1 分後、自動スクラムを切って弁を絞り、逃がし弁が開いた所 */
const look = (plant, s) => { const { v, Q } = plant, h = heats(plant, s), steam = h.valve / Q; return { pressure: s.pressure / 1e6, void: s.void, fuel: s.fuel - 273.15, neutron: s.neutron, rod: s.rod, flow: s.flow, steam, turbine: s.scram || steam < v.bypass ? 0 : steam, valve: s.valve, relief: h.relief / Q / v.relief }; };
const after = (acts, end, until = () => false) => { const plant = plantOf(); let found = null; const { state } = run(plant, acts, end, 0, (s) => { if (!found && until(s)) found = s; }); return look(plant, found ?? state); };
const statesFor = () => [after([], 1), after(EXPERIMENTS['bwr-flow-1'].acts, 600), after([[10, scram]], 70), after([[10, set({ valve: 0.5, autoScram: false })]], 600, (s) => s.pressure >= 7.8e6)];
const out = process.argv[1].endsWith('figure.mjs') ? process.argv[2] : undefined;
if (out) {
  const states = statesFor(); console.log(states);
  const html = `<!doctype html><meta charset="utf-8"><style>:root{${theme}}body{margin:0;background:var(--color-panel);font-family:system-ui,'Hiragino Sans',sans-serif;display:grid;grid-template-columns:814px 814px;gap:10px}</style>${states.map((s) => draw('wide', s)).join('')}`;
  const tall = html.replace(/<svg[\s\S]*$/, '').replace('814px 814px', '530px 530px 530px') + states.slice(0, 3).map((s) => draw('tall', s)).join('');
  const chrome = await launch();
  for (const [name, page, w, h] of [['wide', html, 1640, 810], ['tall', tall, 1620, 690]]) { const file = out.replace('.png', `-${name}.html`); writeFileSync(file, page); await chrome.size(w, h); await chrome.open(pathToFileURL(file).href); await chrome.shot(out.replace('.png', `-${name}.png`)); }
  await chrome.close();
}
