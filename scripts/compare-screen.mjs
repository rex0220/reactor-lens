// @ts-check
// 公開した版と、いまのコードの画面を、同じ共有 URL で描き、違いが無いことを確かめる（DEF-12・DEF-16・SHR-07・SHR-08、docs/architecture.md 7.12 の 3B-13・3RB-07、8.12）。
//
// 使い方: node scripts/compare-screen.mjs [タグ。省けば v1.2.0] [分けた何番目/いくつ。省けば 0/1]。メモリーを使うので、0/12〜11/12 のように分けて、4 組ずつ動かす
// 開く URL は、その版の一覧（tests/urls/）の全部。開いた所と、図と値の欄の選ぶボタンを 1 つずつ押した所、1 区間進めた所を、2 つの言語で比べる。使い方の案内は、文を直していない版とだけ、初めの 1 回だけ開いて比べる（下の `BEFORE_BWR`）。
// 比べるもの: 実験を選ぶ欄（v1.1.0 までの版では、炉型の名前も）を除いた、画面の HTML の全部（文字、図の座標、読み上げの名前、押せるかどうか）。並びと大きさは、本物の Chrome で見る（7.12）。
// タグの無い所（GitHub の浅い写し）では動かない。
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Window } from 'happy-dom';
import { loaderOf } from './runs.mjs';

const tag = process.argv[2] ?? 'v1.2.0';
const [part = 0, parts = 1] = (process.argv[3] ?? '0/1').split('/').map(Number);
/** 沸騰水型を足す前の版。図に添えた炉型の名前が無い。案内の文も、いまと違う。v1.2.0 で、沸騰水型のことを足し、加圧水型だけの話にそう書いたので、比べない（7.11）。いまの文は tests/help.test.ts で確かめる */
const BEFORE_BWR = ['v1.0.0', 'v1.1.0'];
const isBefore = BEFORE_BWR.includes(tag);

// 画面のコードが使う、ブラウザーの名前を置く
const window = /** @type {any} */ (new Window({ url: 'https://lens.test/', width: 1280, height: 900 }));
/** 予約された描画 @type {FrameRequestCallback[]} */
let frames = [];
let clock = 0;
const extra = {
  window,
  requestAnimationFrame: (/** @type {FrameRequestCallback} */ draw) => frames.push(draw),
  cancelAnimationFrame: () => {},
  // 動きを減らす設定にして、進めた結果を、すぐに出す
  matchMedia: (/** @type {string} */ query) => ({ matches: query.includes('reduced-motion'), addEventListener: () => {}, removeEventListener: () => {} }),
  IS_REACT_ACT_ENVIRONMENT: true,
};
for (const name of Object.getOwnPropertyNames(window)) {
  if (name in globalThis && !['navigator', 'localStorage', 'Event', 'CustomEvent', 'EventTarget'].includes(name)) continue;
  const value = window[name];
  Object.defineProperty(globalThis, name, { value: typeof value === 'function' && !/^[A-Z]/.test(name) ? value.bind(window) : value, configurable: true, writable: true });
}
for (const [name, value] of Object.entries(extra)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
Object.assign(window, { requestAnimationFrame: extra.requestAnimationFrame, matchMedia: extra.matchMedia });
performance.now = () => clock;

const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');

/** 予約された描画を、無くなるまで進める */
function settle() {
  for (let count = 0; frames.length > 0; count += 1) {
    if (count > 5000) throw new Error('動きが終わりません');
    clock += 16;
    const due = frames;
    frames = [];
    act(() => {
      for (const draw of due) draw(clock);
    });
  }
}
/** 大きい図の説明に添えた、炉型の名前の数。前の版と比べるときは、いまのコードだけにある */
let typeNames = 0;
/**
 * 画面の HTML。違ってよいものは、除く（7.12）。実験を選ぶ欄は、選んでいる実験だけを残す。沸騰水型を足す前の版と比べるときは、大きい図の説明に添えた、炉型の名前も消す。
 * 自動で付く ID は、描いた回数で変わるので、出てきた順の番号にする。
 */
function read() {
  const ids = new Map();
  const { value } = /** @type {HTMLSelectElement} */ (document.querySelector('header select'));
  const all = document.body.innerHTML.replace(/<label[^>]*>(?:(?!<\/label>)[^])*<\/select><\/label>/, `［${value}］`);
  const page = !isBefore ? all : all.replace(/<span aria-hidden="true" class="[^"]* md:hidden">(?:加圧水型|PWR)<\/span>/g, () => {
    typeNames += 1;
    return '';
  });
  return page.replace(/_r_[0-9a-z]+_/g, (id) => ids.get(id) ?? (ids.set(id, `id${ids.size}`), ids.get(id)));
}
const click = (/** @type {Element} */ element) => {
  act(() => void element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  settle();
};
/** 図と値の欄の、1 つを選ぶボタン。選ぶと、ほかのボタンが増えることがある（波形の幅など） */
const choices = () => [...document.querySelectorAll('main button[aria-pressed]')];
const buttonOf = (/** @type {string} */ name) => {
  const found = [...document.querySelectorAll('button')].find((button) => (button.getAttribute('aria-label') ?? button.textContent)?.trim() === name);
  if (!found) throw new Error(`ボタン「${name}」がありません`);
  return found;
};

/** 1 つの URL を開き、所々の HTML を集める @param {Function} App @param {string} url @param {string} language @param {boolean} withHelp */
function visit(App, url, language, withHelp) {
  localStorage.setItem('reactor-lens-language', language);
  history.replaceState(null, '', `/#${url}`);
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(/** @type {any} */ (place));
  act(() => root.render(createElement(/** @type {any} */ (App))));
  settle();
  const seen = [read()];
  for (let i = 0; i < choices().length; i += 1) {
    click(/** @type {Element} */ (choices()[i]));
    seen.push(read());
  }
  click(buttonOf('Step ▶'));
  seen.push(read());
  if (withHelp) {
    click(buttonOf(language === 'ja' ? '使い方' : 'Help'));
    const dialog = /** @type {Element} */ (document.querySelector('dialog'));
    for (const tab of dialog.querySelectorAll('[role="tab"]')) {
      click(tab);
      seen.push(read());
    }
  }
  act(() => root.unmount());
  place.remove();
  frames = [];
  return seen;
}

/** 初めて違う所の、前後 @param {string} old @param {string} now */
function firstGap(old, now) {
  let at = 0;
  while (at < old.length && old[at] === now[at]) at += 1;
  return `…${old.slice(Math.max(at - 80, 0), at + 80)}…\n    → …${now.slice(Math.max(at - 80, 0), at + 80)}…`;
}

const folder = mkdtempSync(join(tmpdir(), 'reactor-lens-'));
/** @type {string[]} */
const found = [];
let [opened, screens] = [0, 0];
try {
  execFileSync('tar', ['-x', '-C', folder], { input: execFileSync('git', ['archive', tag, 'src', 'tsconfig.json', 'package.json'], { maxBuffer: 2 ** 28 }) });
  symlinkSync(join(process.cwd(), 'node_modules'), join(folder, 'node_modules')); // React は、2 つの画面で同じものを使う
  const sides = await Promise.all([folder, process.cwd()].map((root) => loaderOf(root)));
  const [Old, Now] = await Promise.all(sides.map(async ({ load }) => (await load('ui/App.tsx')).App));
  const urls = [...new Set(readFileSync(`tests/urls/${tag}-arm64.txt`, 'utf8').split('\n').filter((line) => line.startsWith('v=')).map((line) => /** @type {string} */ (line.split('\t')[0])))];
  for (const [index, url] of urls.entries()) {
    if (index % parts !== part) continue;
    opened += 1;
    for (const language of ['ja', 'en']) {
      const [old, now] = [Old, Now].map((App) => visit(App, url, language, opened === 1 && !isBefore));
      if (old.length !== now.length) found.push(`${index} ${language}: 画面の数 ${old.length} → ${now.length}`);
      old.forEach((page, i) => {
        screens += 1;
        if (page !== now[i]) found.push(`${index} ${language} の ${i} 番目: ${firstGap(page, now[i] ?? '')}`);
      });
    }
  }
  await Promise.all(sides.map(({ close }) => close()));
} finally {
  rmSync(folder, { recursive: true });
}
for (const line of found.slice(0, 10)) console.error(line);
console.log(`${tag} の画面と比べました（${process.arch}、${part}/${parts}）。URL ${opened} 個、画面 ${screens} 枚。違い ${found.length} 枚`);
const isCounted = !isBefore || typeNames === screens;
if (!isCounted) console.error(`炉型の名前の数が合いません: ${typeNames} / ${screens}`);
process.exit(found.length === 0 && screens > opened * 2 && isCounted ? 0 : 1);
