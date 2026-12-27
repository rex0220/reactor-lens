// @ts-check
// 公開するもの（dist/）の確かめ（docs/architecture.md 5.15、REL-01・REL-02）。ワークフローが、ビルドの後に走らせる。
//
// 使い方: node scripts/check-dist.mjs [フォルダー。省くと dist] [--base /reactor-lens/]
// 問題が無ければ 0、あれば書き出して 1 で終わる。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';

/** 置いてよいもの。試作・ソースマップ・実験の元のファイルなどが混ざったら気づく */
const ALLOWED = [/^index\.html$/, /^favicon\.svg$/, /^license\.txt$/, /^third-party-licenses\.md$/, /^tailwindcss-license\.txt$/, /^assets\/[\w-]+\.(?:js|css)$/];
/** ライセンスの原文と、その表示を置くところ（5.13） */
const LICENSES = [
  ['Reactor Lens', 'LICENSE', 'license.txt'],
  ['react', 'node_modules/react/LICENSE', 'third-party-licenses.md'],
  ['react-dom', 'node_modules/react-dom/LICENSE', 'third-party-licenses.md'],
  ['scheduler', 'node_modules/scheduler/LICENSE', 'third-party-licenses.md'],
  ['tailwindcss', 'node_modules/tailwindcss/LICENSE', 'tailwindcss-license.txt'],
];
/** index.html に書いてよいタグと属性 @type {Readonly<Record<string, readonly string[]>>} */
const ATTRIBUTES = {
  html: ['lang'],
  head: [],
  meta: ['charset', 'name', 'content'],
  link: ['rel', 'type', 'href', 'crossorigin'],
  script: ['type', 'src', 'crossorigin'],
  body: [],
  div: ['id'],
};
/** 読んでよいファイル */
const SCRIPT = /^assets\/[\w-]+\.js$/;
/** `type` は、省くか、この種類。違うと、ブラウザーが読まない @type {Readonly<Record<string, { readonly form: RegExp; readonly type: string }>>} */
const LINKS = { icon: { form: /^favicon\.svg$/, type: 'image/svg+xml' }, stylesheet: { form: /^assets\/[\w-]+\.css$/, type: 'text/css' } };
/** HTML の空白。`\s` は U+00A0 なども含むが、それで区切ったタグを、ブラウザーは別の名前のタグとして読む */
const SPACE = '[ \t\n\f\r]';
const ATTRIBUTE = new RegExp(`${SPACE}+([a-z]+)(?:="([^"]*)")?`, 'g');
/** タグの名前の後ろ、`>` の手前まで */
const REST = `(?:${SPACE}+[a-z]+(?:="[^"]*")?)*${SPACE}*`;
/** Vite の書き出す形のタグ。題とスクリプトは、中に別のタグを書けるので、閉じるところまでを 1 つとみなす */
const TAG = new RegExp(`<title>[^<]*</title>|<(script)${REST}></script>|<(html|head|meta|link|body|div)${REST}/?>|</(?:html|head|body|div)>`, 'g');

const { values, positionals } = parseArgs({ allowPositionals: true, options: { base: { type: 'string', default: '/' } } });
const dir = positionals[0] ?? 'dist';
const { base } = values;
/** @type {string[]} */
const problems = [];

/** あって、空でない。 @param {string} path */
const isFilled = (path) => existsSync(join(dir, path)) && statSync(join(dir, path)).size > 0;
/** @param {string} path */
const read = (path) => (isFilled(path) ? readFileSync(join(dir, path), 'utf8') : '');

if (!isFilled('index.html')) {
  problems.push(`${dir}/index.html が無い`);
} else {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).replaceAll('\\', '/'));
  for (const file of files) {
    if (!ALLOWED.some((form) => form.test(file))) problems.push(`公開しないはずのファイルがある: ${file}`);
    // このサイトの CSS は、ほかのファイルを読まない
    if (file.endsWith('.css') && /@import|url\(\s*["']?(?!data:|#)/i.test(read(file))) problems.push(`${file} が、ほかのファイルを読んでいる`);
  }

  // 決めたタグを取り除いて、`<` が残れば断る。知らない書き方は、読み解こうとしない
  /** @type {Set<string>} */
  const found = new Set();
  const rest = read('index.html')
    .replace(/^<!doctype html>/i, '')
    .replace(TAG, (tag, script, name) => {
      const kind = script ?? name;
      if (kind === undefined) return ''; // 題と、閉じるタグ
      const attributes = [...tag.matchAll(ATTRIBUTE)].map(([, key = '', value = '']) => /** @type {const} */ ([key, value]));
      const { type, src, rel, href, id } = Object.fromEntries(attributes);
      const isKnown = attributes.every(([key]) => ATTRIBUTES[kind]?.includes(key)) && new Set(attributes.map(([key]) => key)).size === attributes.length;
      /** @type {readonly [string, string | undefined, RegExp] | undefined} */
      const file = kind === 'script' ? ['script', type === 'module' ? src : undefined, SCRIPT] : kind === 'link' ? [rel ?? '', href, LINKS[rel ?? '']?.form ?? /$^/] : undefined;
      if (file !== undefined) {
        const [use, address = '', form] = file;
        const path = address.startsWith(base) ? address.slice(base.length) : '';
        if (!form.test(path)) problems.push(`index.html が、決めた場所にないものを読んでいる: ${tag}`);
        else if (!isFilled(path)) problems.push(`index.html の読む ${address} が無い`);
        else if (kind === 'link' && type !== undefined && type !== LINKS[use]?.type) problems.push(`index.html が、種類の違うものとして読んでいる: ${tag}`);
        else found.add(use);
      }
      if (id === 'root') found.add('root');
      if (!isKnown) problems.push(`index.html に、決めていない属性がある: ${tag}`);
      return '';
    });
  const left = rest.indexOf('<');
  if (left >= 0) problems.push(`index.html に、決めていない書き方がある: ${rest.slice(left, left + 80)}`);
  if (!found.has('script')) problems.push('index.html がスクリプトを読んでいない');
  if (!found.has('stylesheet')) problems.push('index.html がスタイルを読んでいない');
  if (!found.has('root')) problems.push('index.html に、画面を描く場所（id="root"）が無い');

  // 表示は、もとの文と照らし合わせる
  for (const [name = '', from = '', place = ''] of LICENSES) {
    const original = readFileSync(new URL(`../${from}`, import.meta.url), 'utf8');
    const text = read(place);
    // third-party-licenses.md は、部品ごとに「## 名前 - 版 (種類)」の見出しがある
    const section = place.endsWith('.md') ? (text.split(/^## /m).find((each) => each.startsWith(`${name} - `)) ?? '') : text;
    if (!section.includes(original)) problems.push(`${place} に、${name} の表示が無い`);
  }
}

for (const problem of problems) console.error(problem);
if (problems.length > 0) process.exitCode = 1;
else console.log(`${dir} は公開できます（${base}）`);
