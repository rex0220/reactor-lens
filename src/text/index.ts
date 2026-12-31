import { en } from './en';
import { ja } from './ja';

// 言語ごとの辞書（docs/architecture.md 5.9）。

export type Text = typeof ja;

export const LANGUAGES = { ja: '日本語', en: 'English' } as const;
export type Language = keyof typeof LANGUAGES;
export const isLanguage = (value: unknown): value is Language => typeof value === 'string' && Object.hasOwn(LANGUAGES, value);
/** ブラウザーの言語から、初めの言語を決める。日本語なら日本語、ほかは英語。 */
export const languageFor = (preferred: string): Language => (/^ja\b/i.test(preferred) ? 'ja' : 'en');
export const TEXTS: Readonly<Record<Language, Text>> = { ja, en };
export { type Around, changeText, controlName, endText, eventText, stopText } from './events';
export { rodRuleOf } from './rod-control';
export { COEFFICIENT_UNITS, differenceText, longestOf, rangeOf, readBoron, readNumber, settingText, writeBoron, writeNumber } from './settings';
export { multipleText, tenfoldText } from './startup';
export { tellStory, type ToldStory } from './story';
