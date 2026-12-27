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

/**
 * ソース 1 つの違反。file は絶対パス。読み込んでよいのは、`allowed` の中のファイルだけ。
 * `types` の中からは、型だけを読み込んでよい。文の頭が `import type` か `export type` のものだけを、型の読み込みとみなす（1E-05）。
 */
function violations(file: string, source: string, allowed: readonly string[] = [ENGINE], types: readonly string[] = []): string[] {
  const code = stripComments(source);
  // 前に `.` があれば、文字列の中の場所の名前（'start.from'）
  const outside = [...code.matchAll(/(?<!['".])\b(?:from|import)\s*(['"])([^'"]+)\1/g)].filter(({ index, 2: name = '' }) => {
    const head = code.slice(0, index).split(/\b(?=(?:import|export)\b)/).at(-1) ?? '';
    // `import type from './x'` は、`type` という名前の値を読み込む
    const isType = /^(?:import|export)\s+type\b(?!\s*(?:,|$))/.test(head);
    return !name.startsWith('.') || ![...allowed, ...(isType ? types : [])].some((root) => relative(root, resolve(dirname(file), name)).split(sep)[0] !== '..');
  });
  return [...outside.map((match) => `import ${match[2]}`), ...(code.match(FORBIDDEN) ?? [])];
}

/** 調べるファイル。TypeScript と JavaScript のソースを、どの拡張子でも拾う */
const isSource = (name: string): boolean => /\.[cm]?[jt]sx?$/.test(name);
const filesIn = (root: string): string[] =>
  readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter(isSource)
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
  /** 読み込んでよいフォルダーと、型だけを読み込んでよいフォルダー。どれも、React と DOM と時計を使わない */
  const ALLOWED = [
    [SAMPLES, [ENGINE, SAMPLES], []],
    [EXPLAIN, [ENGINE, EXPLAIN], []],
    [SHARE, [ENGINE, SAMPLES, SHARE], []],
    [TEXT, [SHARE, TEXT], [ENGINE, SAMPLES, EXPLAIN]],
    [MODEL, [ENGINE, EXPLAIN, SHARE, MODEL], []],
  ] as const;
  const roots = [ENGINE, ...ALLOWED.map(([root]) => root)];

  it.each(ALLOWED.flatMap(([root, allowed, types]) => filesIn(root).map((file) => [relative(folder(''), file), file, allowed, types] as const)))('%s', (_, file, allowed, types) => {
    expect(violations(file, readFileSync(file, 'utf8'), allowed, types)).toEqual([]);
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
    expect(['a.ts', 'a.tsx', 'a.mts', 'a.cts', 'a.js', 'a.jsx', 'a.mjs', 'a.cjs', 'rated.json', 'README.md', 'a.ts.txt'].filter(isSource)).toEqual(['a.ts', 'a.tsx', 'a.mts', 'a.cts', 'a.js', 'a.jsx', 'a.mjs', 'a.cjs']);
  });

  it('型だけを読み込んでよいフォルダーから、値を読み込むと、違反になる（1E-05）', () => {
    const file = join(TEXT, 'x.ts');
    const check = (source: string): string[] => violations(file, source, [SHARE, TEXT], [ENGINE, EXPLAIN]);
    expect(check(`import type { Stop } from '../engine';\nexport type { Story } from '../explain';\nimport type {\n  A,\n} from '../engine';\nimport type Plant from '../engine';`)).toEqual([]);
    for (const wrong of [`import { inspect } from '../engine';`, `import { type Stop } from '../engine';`, `import type, { inspect } from '../engine';`, `import type from '../engine';`, `export { inspect } from '../engine';`, `export * from '../engine';`, `import '../engine';`]) expect(check(wrong), wrong).toEqual(['import ../engine']);
    // 前の文が型の読み込みでも、後の文は別に見る
    expect(check(`import type { Stop } from '../engine';\nimport { explain } from '../explain';\nimport type { Digest } from '../explain';`)).toEqual(['import ../explain']);
    expect(check(`import type { SampleId } from '../samples';`)).toEqual(['import ../samples']);
    expect(check(`import type { ReactNode } from 'react';`)).toEqual(['import react']);
  });
});
