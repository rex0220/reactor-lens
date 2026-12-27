import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const folder = (name: string): string => fileURLToPath(new URL(`../src/${name}`, import.meta.url));
const ENGINE = folder('engine');
const SAMPLES = folder('samples');
const EXPLAIN = folder('explain');
const SHARE = folder('share');
const TEXT = folder('text');
const MODEL = folder('ui/model');

/**
 * エンジンで使わない書き方（ENG-01: ブラウザーの API、ENG-02: 実行のたびに変わる値）。
 * `random` は、取り出し方がいろいろあるので、どこにあっても違反にする。`Math` は `Math.名前` の形だけを許す。その場で読み込む `import()` と `import.meta` も使わない。
 * うっかりの違反を見つけるためのもので、わざと隠した書き方を、すべて防ぐものではない（付録 B.3 の 0D-02）。
 */
const FORBIDDEN =
  /\b(?:window|document|navigator|localStorage|sessionStorage|fetch|XMLHttpRequest|WebSocket|Worker|requestAnimationFrame|setTimeout|setInterval|queueMicrotask|performance|Date|Intl|random|crypto|globalThis|self|process|require|console|Reflect|eval|Function|constructor)\b|\bMath\b(?!\s*\.\s*\w)|\bimport\s*[(.]/g;

/** コメントを空白にする。文字列は残す。中の `//` をコメントとみなすと、その後ろの違反を見逃す。 */
const stripComments = (source: string): string =>
  source.replace(/(['"`])(?:\\[\s\S]|(?!\1)[^\\])*\1|\/\*[\s\S]*?\*\/|\/\/.*$/gm, (part, quote: string | undefined) => (quote === undefined ? ' ' : part));

/** ソース 1 つの違反。file は絶対パス。読み込んでよいのは、`allowed` の中のファイルだけ。 */
function violations(file: string, source: string, allowed: readonly string[] = [ENGINE]): string[] {
  const code = stripComments(source);
  // 前に `.` があれば、文字列の中の場所の名前（'start.from'）
  const imported = [...code.matchAll(/(?<!['".])\b(?:from|import)\s*(['"])([^'"]+)\1/g)].map((match) => match[2] ?? '');
  const isInside = (name: string): boolean => allowed.some((root) => relative(root, resolve(dirname(file), name)).split(sep)[0] !== '..');
  const outside = imported.filter((name) => !name.startsWith('.') || !isInside(name));
  return [...outside.map((name) => `import ${name}`), ...(code.match(FORBIDDEN) ?? [])];
}

const filesIn = (root: string): string[] =>
  readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => join(root, name));

describe('エンジンの境界（ENG-01・ENG-02）', () => {
  const files = filesIn(ENGINE);

  it('エンジンのファイルを見つけている', () => {
    expect(files).toContain(join(ENGINE, 'definition', 'parse.ts'));
  });

  it.each(files)('%s は、外の部品とブラウザーの API を使わない', (file) => {
    expect(violations(file, readFileSync(file, 'utf8'))).toEqual([]);
  });

  it('違反を見つけられる', () => {
    const file = join(ENGINE, 'definition', 'x.ts');
    expect(violations(file, `import { useState } from 'react';`)).toEqual(['import react']);
    expect(violations(file, `import data from '../../samples/rated.json';`)).toEqual(['import ../../samples/rated.json']);
    expect(violations(file, `import{a}from'react';import"node:fs";export * from "vue";`)).toEqual(['import react', 'import node:fs', 'import vue']);
    expect(violations(file, `const m = import('node:fs');`)).toEqual(['import(']);
    expect(violations(file, `const t = Date.now() + Math.random() + Math['random']();`)).toEqual(['Date', 'random', 'Math', 'random']);
    expect(violations(file, `const url = "//"; const get = () => Reflect.get(globalThis, 'location'); // window`)).toEqual(['Reflect', 'globalThis']);
    expect(violations(file, `import x/**/from "react"`)).toEqual(['import react']);
    expect(violations(file, `const n = Reflect.get(Math, "ran" + "dom")();`)).toEqual(['Reflect', 'Math']);
    expect(violations(file, `const m = Math; eval('1'); new Function('return 1'); (() => 1).constructor('return 1');`)).toEqual(['Math', 'eval', 'Function', 'constructor']);
    expect(violations(file, `const y = Math.max(1, Math . min(2, 3));`)).toEqual([]);
    expect(violations(file, `/* window */ import { a } from '../units'; // window は使わない`)).toEqual([]);
  });
});

describe('実験・解説・見え方・文・画面のモデルの境界（設計書 5.2）', () => {
  /** 読み込んでよいフォルダー。どれも、React と DOM と時計を使わない */
  const ALLOWED = [
    [SAMPLES, [ENGINE, SAMPLES]],
    [EXPLAIN, [ENGINE, EXPLAIN]],
    [SHARE, [ENGINE, SAMPLES, SHARE]],
    [TEXT, [ENGINE, SAMPLES, EXPLAIN, SHARE, TEXT]],
    [MODEL, [ENGINE, SAMPLES, EXPLAIN, SHARE, MODEL]],
  ] as const;
  const roots = [ENGINE, ...ALLOWED.map(([root]) => root)];

  it.each(ALLOWED.flatMap(([root, allowed]) => filesIn(root).map((file) => [relative(folder(''), file), file, allowed] as const)))('%s', (_, file, allowed) => {
    expect(violations(file, readFileSync(file, 'utf8'), allowed)).toEqual([]);
  });

  it('どのフォルダーも、DOM と Node.js の型を外して、型を検査する', () => {
    const { compilerOptions, include } = JSON.parse(readFileSync(folder('../tsconfig.json'), 'utf8')) as { compilerOptions: { lib: string[]; types: string[] }; include: string[] };
    expect([compilerOptions.lib, compilerOptions.types]).toEqual([['ES2022'], []]);
    expect(include.map((name) => folder(`../${name}`)).sort()).toEqual([...roots].sort());
    // 外した型を足し直さない
    for (const root of roots) for (const file of filesIn(root)) expect(readFileSync(file, 'utf8')).not.toMatch(/\/\/\/\s*<reference|\bdeclare\b/);
  });

  it('ファイルを見つけていて、違反を見つけられる', () => {
    for (const root of roots) expect(filesIn(root).length).toBeGreaterThan(0);
    const file = join(MODEL, 'x.ts');
    expect(violations(file, `import { useState } from 'react'; import '../panels/Panel'; import { a } from './player';`, [ENGINE, MODEL])).toEqual(['import react', 'import ../panels/Panel']);
    expect(violations(file, `const now = performance.now();`, [ENGINE, MODEL])).toEqual(['performance']);
  });
});
