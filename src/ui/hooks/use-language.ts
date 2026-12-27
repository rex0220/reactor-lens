import { useCallback, useEffect, useState } from 'react';
import { isLanguage, type Language, languageFor } from '../../text';

/** 覚えておく名前 */
const KEY = 'reactor-lens-language';

// localStorage が使えない設定のブラウザーでも、覚えないだけで動く。
function recall(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
function remember(language: Language): void {
  try {
    localStorage.setItem(KEY, language);
  } catch {
    // 覚えられなくても、画面は動く
  }
}

/** 画面の言語（UI-05）。初めはブラウザーの言語に合わせ、選んだら覚える。 */
export function useLanguage(): readonly [Language, (language: Language) => void] {
  const [language, setLanguage] = useState<Language>(() => {
    const saved = recall();
    return isLanguage(saved) ? saved : languageFor(navigator.language);
  });
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  const choose = useCallback((next: Language): void => {
    remember(next);
    setLanguage(next);
  }, []);
  return [language, choose];
}
