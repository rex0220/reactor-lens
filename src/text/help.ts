import type { Language } from '.';
import type { ReactorType } from '../engine';
import { helpEn } from './help-en';
import { helpJa } from './help-ja';

// 使い方の案内の、文によらない決まり（docs/architecture.md 5.13）。文は help-ja.ts・help-en.ts。

/** タブの順 */
export const HELP_TABS = ['start', 'screen', 'moving', 'words', 'about'] as const;
export type HelpTab = (typeof HELP_TABS)[number];

/** 名前と説明。3 つ目は、実験の見どころか、説明の続き */
export type HelpRow = readonly [name: string, text: string, look?: string];
export interface HelpSection {
  readonly heading: string;
  readonly rows: readonly HelpRow[];
  readonly note?: string;
}
export interface HelpTexts extends Readonly<Record<Exclude<HelpTab, 'start'>, readonly HelpSection[]>> {
  /** `?` のボタンの名前 */
  readonly open: string;
  readonly title: string;
  readonly close: string;
  readonly tabList: string;
  readonly tabs: Readonly<Record<HelpTab, string>>;
  readonly readme: string;
  /** リンクの読み上げに添える */
  readonly newTab: string;
  readonly start: {
    readonly intro: string;
    /** 手順を始める前に、そろえておくこと */
    readonly before: string;
    readonly steps: readonly (readonly [action: string, result: string])[];
    /** 実験の見どころ。炉型で分ける（7.11） */
    readonly experiments: Readonly<Record<ReactorType, HelpSection>>;
    readonly notes: readonly string[];
  };
}
export const HELP_TEXTS: Readonly<Record<Language, HelpTexts>> = { ja: helpJa, en: helpEn };

/** くわしい説明（画面の言語の README） */
export const README_URLS: Readonly<Record<Language, string>> = {
  ja: 'https://github.com/rex0220/reactor-lens/blob/main/README.ja.md',
  en: 'https://github.com/rex0220/reactor-lens/blob/main/README.md',
};

/** 文の部品。name は、画面にある名前 */
export interface HelpPart {
  readonly kind: 'text' | 'name';
  readonly text: string;
}

/** 案内の文を、印（`[名前]`）で部品に分ける。閉じていない印は、ただの文字として残す。HTML としては読まない */
export function helpParts(text: string): readonly HelpPart[] {
  const parts: HelpPart[] = [];
  const push = (kind: HelpPart['kind'], part: string | undefined): void => {
    if (part !== undefined && part !== '') parts.push({ kind, text: part });
  };
  let end = 0;
  for (const { index, 0: whole, 1: name } of text.matchAll(/\[([^[\]]+)\]/g)) {
    push('text', text.slice(end, index));
    push('name', name);
    end = index + whole.length;
  }
  push('text', text.slice(end));
  return parts;
}
