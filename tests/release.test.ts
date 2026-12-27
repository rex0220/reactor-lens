import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin, UserConfig } from 'vite';
import { describe, expect, it } from 'vitest';
import config from '../vite.config';

// ライセンスの表示（REL-02）。docs/architecture.md 5.13。公開のしくみと `dist/` の確かめは publish.test.ts。

const read = (name: string): string => readFileSync(fileURLToPath(new URL(`../${name}`, import.meta.url)), 'utf8');

describe('ビルドに入れる、ライセンスの表示（REL-02）', () => {
  const { build, plugins } = config as UserConfig;
  const ours = plugins!.flat().find((plugin): plugin is Plugin => (plugin as Plugin | undefined)?.name === 'reactor-lens:licenses')!;
  const files = new Map<string, string>();
  (ours.generateBundle as (this: unknown) => void).call({ emitFile: ({ fileName, source }: { fileName: string; source: Uint8Array }) => files.set(fileName, new TextDecoder().decode(source)) });

  it('この教材と、CSS に入る Tailwind CSS の表示を、もとの文のまま置く。ビルドのときだけ働く', () => {
    expect(ours.apply).toBe('build');
    expect(Object.fromEntries(files)).toEqual({ 'license.txt': read('LICENSE'), 'tailwindcss-license.txt': read('node_modules/tailwindcss/LICENSE') });
    for (const text of files.values()) expect(text).toContain('Permission is hereby granted, free of charge');
  });

  it('JavaScript に入る部品の表示は、Vite が書き出す。表示に出ない部品を入れない', () => {
    expect([build?.license, build?.modulePreload]).toEqual([{ fileName: 'third-party-licenses.md' }, { polyfill: false }]);
  });

  it('README から、サイトに置いた表示へリンクしている', () => {
    for (const name of ['README.md', 'README.ja.md']) for (const file of ['third-party-licenses.md', 'tailwindcss-license.txt']) expect(read(name)).toContain(`](https://rex0220.github.io/reactor-lens/${file})`);
  });
});
