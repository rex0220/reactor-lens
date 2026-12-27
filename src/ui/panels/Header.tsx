import type { ReactNode } from 'react';
import { SAMPLE_IDS, type SampleId } from '../../samples';
import { type Language, LANGUAGES, type Text } from '../../text';
import { Segments } from './Button';
import { HelpButton } from './HelpButton';

const LANGUAGE_CHOICES = (Object.keys(LANGUAGES) as Language[]).map((key) => ({ key, label: key.toUpperCase(), name: LANGUAGES[key], note: LANGUAGES[key], lang: key }));

interface HeaderProps {
  readonly text: Text;
  readonly language: Language;
  readonly onLanguage: (language: Language) => void;
  readonly sample: SampleId;
  readonly onSample: (sample: SampleId) => void;
  /** 言語の左に置くボタン */
  readonly children: ReactNode;
}

/** 題名と、実験と言語を選ぶ欄と、使い方の `?` */
export function Header({ text, language, onLanguage, sample, onSample, children }: HeaderProps) {
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1 max-[32rem]:gap-x-1">
      <h1 className="text-lg leading-7 font-bold whitespace-nowrap max-md:text-base max-[32rem]:text-[0.9375rem]">{text.title}</h1>
      {/* 名前が入らなければ、次の行に送る。名前を切らないため */}
      <label className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
        {/* 狭い窓では、題名と言語と 1 行に収めるため、読み上げだけに残す */}
        <span className="max-md:sr-only">{text.sample}</span>
        <select value={sample} onChange={({ target }) => onSample(target.value as SampleId)} className="min-w-0 rounded border border-line bg-raised px-1.5 py-0.5 text-sm font-semibold text-ink">
          {SAMPLE_IDS.map((id) => (
            <option key={id} value={id}>
              {text.samples[id]}
            </option>
          ))}
        </select>
      </label>
      <div className="ml-auto flex shrink-0 items-center gap-2 max-[32rem]:gap-1">
        {children}
        <Segments label={text.language} current={language} choices={LANGUAGE_CHOICES} onChoose={onLanguage} />
        <HelpButton language={language} />
      </div>
    </header>
  );
}
