import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ENGINE = fileURLToPath(new URL('../src/engine', import.meta.url));

/**
 * エンジンで使わない書き方（ENG-01: ブラウザーの API、ENG-02: 実行のたびに変わる値）。
 * `random` は、取り出し方がいろいろあるので、どこにあっても違反にする。その場で読み込む `import()` と `import.meta` も使わない。
 */
const FORBIDDEN =
  /\b(?:window|document|navigator|localStorage|sessionStorage|fetch|XMLHttpRequest|WebSocket|Worker|requestAnimationFrame|setTimeout|setInterval|queueMicrotask|performance|Date|Intl|random|crypto|globalThis|self|process|require|console)\b|\bMath\s*\[|\bimport\s*[(.]/g;

/** コメントを除く。文字列は残す。中の `//` をコメントとみなすと、その後ろの違反を見逃す。 */
const stripComments = (source: string): string =>
  source.replace(/(['"`])(?:\\[\s\S]|(?!\1)[^\\])*\1|\/\*[\s\S]*?\*\/|\/\/.*$/gm, (part, quote: string | undefined) => (quote === undefined ? '' : part));

/** ソース 1 つの違反。file は絶対パス。読み込んでよいのは、エンジンの中のファイルだけ。 */
function violations(file: string, source: string): string[] {
  const code = stripComments(source);
  // 前に `.` があれば、文字列の中の場所の名前（'start.from'）
  const imported = [...code.matchAll(/(?<!['".])\b(?:from|import)\s*(['"])([^'"]+)\1/g)].map((match) => match[2] ?? '');
  const isInside = (name: string): boolean => relative(ENGINE, resolve(dirname(file), name)).split(sep)[0] !== '..';
  const outside = imported.filter((name) => !name.startsWith('.') || !isInside(name));
  return [...outside.map((name) => `import ${name}`), ...(code.match(FORBIDDEN) ?? [])];
}

describe('エンジンの境界（ENG-01・ENG-02）', () => {
  const files = readdirSync(ENGINE, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => join(ENGINE, name));

  it('エンジンのファイルを見つけている', () => {
    expect(files).toContain(join(ENGINE, 'definition', 'parse.ts'));
  });

  it.each(files)('%s は、外の部品とブラウザーの API を使わない', (file) => {
    const source = readFileSync(file, 'utf8');
    expect(violations(file, source)).toEqual([]);
    expect(source).not.toMatch(/\/\/\/\s*<reference|\bdeclare\b/); // 外した型を足し直さない
  });

  it('DOM と Node.js の型を外して、型を検査する', () => {
    const { compilerOptions, include } = JSON.parse(readFileSync(join(ENGINE, '../../tsconfig.json'), 'utf8')) as { compilerOptions: { lib: string[]; types: string[] }; include: string[] };
    expect([compilerOptions.lib, compilerOptions.types, include]).toEqual([['ES2022'], [], ['src/engine', 'src/samples']]);
  });

  it('違反を見つけられる', () => {
    const file = join(ENGINE, 'definition', 'x.ts');
    expect(violations(file, `import { useState } from 'react';`)).toEqual(['import react']);
    expect(violations(file, `import data from '../../samples/rated.json';`)).toEqual(['import ../../samples/rated.json']);
    expect(violations(file, `import{a}from'react';import"node:fs";export * from "vue";`)).toEqual(['import react', 'import node:fs', 'import vue']);
    expect(violations(file, `const m = import('node:fs');`)).toEqual(['import(']);
    expect(violations(file, `const t = Date.now() + Math.random() + Math['random']();`)).toEqual(['Date', 'random', 'Math[', 'random']);
    expect(violations(file, `const url = "//"; const get = () => Reflect.get(globalThis, 'location'); // window`)).toEqual(['globalThis']);
    expect(violations(file, `/* window */ import { a } from '../units'; // window は使わない`)).toEqual([]);
  });
});
