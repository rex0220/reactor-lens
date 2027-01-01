// @ts-check
// 公開した版と、いまのコードの画面を、同じ共有 URL で描き、違いが無いことを確かめる（DEF-12・DEF-16・DEF-20・SHR-07・SHR-08、docs/architecture.md 7.12 の 3B-13・3RB-07、8.12、10.8）。
//
// 使い方: node scripts/compare-screen.mjs [タグ。省けば v1.4.0] [分けた何番目/いくつ。省けば 0/1]。開いた画面の履歴がプロセスに残り、URL 1 つで 400 MB になることもあるので、1 組を 12 個ほどにする。v1.4.0 なら、0/60〜59/60 に分けて、4 組ずつ動かす
// 開く URL は、その版の一覧（tests/urls/）の全部。開いた所と、図と値の欄の選ぶボタンを 1 つずつ押した所、1 区間進めた所、1 つ戻した所を、2 つの言語で比べる。
// 比べるもの: 実験を選ぶ欄（v1.1.0 までの版では、炉型の名前も）を除いた、画面の HTML の全部（文字、図の座標、読み上げの名前、押せるかどうか）。並びと大きさは、本物の Chrome で見る（7.12）。
// 見どころ（10 章）を足す前の版とは、見どころの出る画面だけ、解説の欄を分けて比べる。見どころとボタンを除いた残りの段落が、前の版と同じで、予定の操作だけが先頭に移っていること。ほかの欄は、文字まで同じであること（6-1-04）。
// 進めた所に見どころがあれば、残りが同じでも、違いとして数える（6-2-01）。
// 使い方の案内は、版ごとに文を足して直すので、開かない。文を 2 か所しか足していない v1.4.0 とだけ、5 つのタブを、HTML のまま比べる（初めの組で。6-2-03）。
// タグの無い所（GitHub の浅い写し）では動かない。
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Window } from 'happy-dom';
import { loaderOf } from './runs.mjs';

const tag = process.argv[2] ?? 'v1.4.0';
const [part = 0, parts = 1] = (process.argv[3] ?? '0/1').split('/').map(Number);
/** 沸騰水型を足す前の版。図に添えた炉型の名前が無い（7.11） */
const BEFORE_BWR = ['v1.0.0', 'v1.1.0'];
const isBefore = BEFORE_BWR.includes(tag);
/** 見どころを足す前の版 */
const isBeforeGuide = [...BEFORE_BWR, 'v1.2.0', 'v1.3.0', 'v1.4.0'].includes(tag);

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
/** 大きい図の説明に添えた、炉型の名前 */
const TYPE_NAME = /<span aria-hidden="true" class="[^"]* md:hidden">(?:加圧水型|PWR)<\/span>/g;
/** その数。前の版と比べるときは、いまのコードだけにある。画面 1 枚に 1 つ */
let typeNames = 0;
/** 描いた画面 @typedef {{ readonly page: string; readonly isStart: boolean; readonly hasGuide: boolean; readonly rest: string; readonly told: readonly string[] }} Screen */
/** 履歴のつまみの読み上げの、始めの状態の書き方。解説の見出しは、進めた後も「0 秒 → 1 秒」と始まるので、使わない（6-2-01） */
const START = /^0 (?:秒、|s, )0 \/ /;
/** 解説の欄で、予定の操作を書いた段落 */
const PLANNED = /予定の操作が入ります|scheduled operation comes/;
/**
 * いまの画面。見どころがあれば、見どころとボタンを除く。`told` は、解説の段落。`rest` は、それも除いた残りの全部
 * @returns {Screen}
 */
function screen() {
  const page = read(document.body);
  if (isBefore) typeNames += document.body.innerHTML.match(TYPE_NAME)?.length ?? 0;
  const isStart = START.test(document.querySelector('.controls input[aria-valuetext*=" / "]')?.getAttribute('aria-valuetext') ?? '');
  if (!isBeforeGuide || !isStart) return { page, isStart, hasGuide: document.querySelector('[data-guide]') !== null, rest: '', told: [] };
  const body = /** @type {HTMLElement} */ (document.body.cloneNode(true));
  /** @type {HTMLSelectElement} */ (body.querySelector('header select')).value = /** @type {HTMLSelectElement} */ (document.querySelector('header select')).value;
  const story = /** @type {HTMLElement} */ (body.querySelector('.story'));
  const guide = story.querySelector('[data-guide]');
  if (guide !== null) {
    guide.remove();
    const head = /** @type {HTMLElement} */ (story.firstElementChild);
    if (head.tagName !== 'DIV' || head.children.length !== 2 || head.children[1]?.tagName !== 'BUTTON') throw new Error(`見出しの行の形が違います: ${head.outerHTML}`);
    head.replaceWith(/** @type {Element} */ (head.firstElementChild));
  }
  const told = [...story.querySelectorAll('.scroll-pane p')].filter((each) => each.closest('[role=status]') === null);
  const texts = told.map(({ outerHTML }) => outerHTML);
  for (const each of told) each.remove();
  return { page, isStart, hasGuide: guide !== null, rest: read(body), told: texts };
}
/** 違い。無ければ null @param {Screen} old @param {Screen} now @returns {string | null} */
function gapOf(old, now) {
  if (!isBeforeGuide || !now.hasGuide) return old.page === now.page ? null : firstGap(old.page, now.page);
  if (!now.isStart) return '進めた所に、見どころがあります';
  guides += 1;
  if (old.rest !== now.rest) return `解説のほか: ${firstGap(old.rest, now.rest)}`;
  const at = old.told.findIndex((each) => PLANNED.test(each));
  const wanted = (at < 0 ? old.told : [old.told[at], ...old.told.filter((_, i) => i !== at)]).join('\n');
  if (at > 0) moved += 1;
  return wanted === now.told.join('\n') ? null : `解説の段落: ${firstGap(wanted, now.told.join('\n'))}`;
}
/** 見どころの出た画面の数と、そのうち、予定の操作を移した数 */
let [guides, moved] = [0, 0];
/**
 * 画面の HTML。違ってよいものは、除く（7.12）。実験を選ぶ欄は、選んでいる実験だけを残す。沸騰水型を足す前の版と比べるときは、大きい図の説明に添えた、炉型の名前も消す。
 * 自動で付く ID は、描いた回数で変わるので、出てきた順の番号にする。
 * @param {HTMLElement} body
 */
function read(body) {
  const ids = new Map();
  const { value } = /** @type {HTMLSelectElement} */ (body.querySelector('header select'));
  const all = body.innerHTML.replace(/<label[^>]*>(?:(?!<\/label>)[^])*<\/select><\/label>/, `［${value}］`);
  return (isBefore ? all.replace(TYPE_NAME, '') : all).replace(/_r_[0-9a-z]+_/g, (id) => ids.get(id) ?? (ids.set(id, `id${ids.size}`), ids.get(id)));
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

/** 1 つの URL を、1 つの言語で開いて、`look` を行う @template T @param {Function} App @param {string} url @param {string} language @param {() => T} look @returns {T} */
function open(App, url, language, look) {
  localStorage.setItem('reactor-lens-language', language);
  history.replaceState(null, '', `/#${url}`);
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(/** @type {any} */ (place));
  act(() => root.render(createElement(/** @type {any} */ (App))));
  settle();
  const seen = look();
  act(() => root.unmount());
  place.remove();
  frames = [];
  return seen;
}
/** 所々の画面を集める */
function visit() {
  const seen = [screen()];
  for (let i = 0; i < choices().length; i += 1) {
    click(/** @type {Element} */ (choices()[i]));
    seen.push(screen());
  }
  for (const name of ['Step ▶', '◀ Step Back']) {
    click(buttonOf(name));
    seen.push(screen());
    if (name === 'Step ▶' && seen.at(-1)?.isStart) throw new Error('進めた所を、始めの状態と見分けられません');
  }
  return seen;
}
/** 使い方の案内の、タブごとの HTML。見どころの行に付けた印は、除く @returns {readonly string[]} */
function guideTabs() {
  click(/** @type {Element} */ (document.querySelector('header button[aria-haspopup=dialog]')));
  return [...document.querySelectorAll('dialog [role=tab]')].map((_, i) => {
    click(/** @type {Element} */ (document.querySelectorAll('dialog [role=tab]')[i]));
    const ids = new Map();
    const html = /** @type {Element} */ (document.querySelector('dialog')).outerHTML.replace(/_r_[0-9a-z]+_/g, (id) => ids.get(id) ?? (ids.set(id, `id${ids.size}`), ids.get(id)));
    return html.replace(/<div data-sample="[^"]+"/g, '<div').replaceAll('<dt tabindex="-1"', '<dt');
  });
}
/** 案内の初めの 2 つのタブで、足してよいもの。手順の段落の続きの文と、説明の続きの段落を、1 つずつ */
const ADDED = [/^(?:[^<>]|<strong class="[^"<>]*">[^<>]+<\/strong>)+$/, /^<p class="[^"<>]*">(?:[^<>]|<strong class="[^"<>]*">[^<>]+<\/strong>)+<\/p>$/];
/** `old` に、`wanted` に合うものを 1 か所だけ足すと `now` になるなら、足したもの。ならなければ null @param {string} old @param {string} now @param {RegExp} wanted */
function addedIn(old, now, wanted) {
  const size = now.length - old.length;
  for (let at = 0; size > 0 && at <= old.length; at += 1) {
    if (now.slice(at + size) === old.slice(at) && wanted.test(now.slice(at, at + size))) return now.slice(at, at + size);
    if (old[at] !== now[at]) return null;
  }
  return null;
}
/** 案内で足した文のほかは、HTML の全部が同じであること @param {readonly string[]} old @param {readonly string[]} now @param {string} language */
function compareGuides(old, now, language) {
  if (old.length !== 5 || now.length !== 5) found.push(`案内 ${language}: タブの数 ${old.length} → ${now.length}`);
  old.forEach((html, tab) => {
    const other = now[tab] ?? '';
    const wanted = ADDED[tab];
    const added = wanted === undefined ? null : addedIn(html, other, wanted);
    console.log(`案内 ${language} の ${tab + 1} つ目のタブ: ${html.length} → ${other.length} 字。${html === other ? '同じ' : `足したもの「${added}」`}`);
    if (wanted === undefined ? html !== other : added === null) found.push(`案内 ${language} の ${tab + 1} つ目のタブ: ${firstGap(html, other)}`);
  });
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
      const [old, now] = /** @type {[Screen[], Screen[]]} */ ([Old, Now].map((App) => open(App, url, language, visit)));
      if (old.length !== now.length) found.push(`${index} ${language}: 画面の数 ${old.length} → ${now.length}`);
      old.forEach((each, i) => {
        screens += 1;
        const other = now[i];
        const gap = other === undefined ? '無い' : gapOf(each, other);
        if (gap !== null) found.push(`${index} ${language} の ${i} 番目: ${gap}`);
      });
    }
  }
  if (tag === 'v1.4.0' && part === 0) for (const language of ['ja', 'en']) {
    const [old, now] = [Old, Now].map((App) => open(App, /** @type {string} */ (urls[0]), language, guideTabs));
    compareGuides(/** @type {readonly string[]} */ (old), /** @type {readonly string[]} */ (now), language);
  }
  await Promise.all(sides.map(({ close }) => close()));
} finally {
  rmSync(folder, { recursive: true });
}
for (const line of found.slice(0, 10)) console.error(line);
console.log(`${tag} の画面と比べました（${process.arch}、${part}/${parts}）。URL ${opened} 個、画面 ${screens} 枚（見どころのある画面 ${guides} 枚、そのうち、予定の操作を移したもの ${moved} 枚）。違い ${found.length} 件`);
const isCounted = !isBefore || typeNames === screens;
if (!isCounted) console.error(`炉型の名前の数が合いません: ${typeNames} / ${screens}`);
process.exit(found.length === 0 && screens > opened * 2 && isCounted ? 0 : 1);
