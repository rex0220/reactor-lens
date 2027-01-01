import type { ReactNode, Ref } from 'react';
import type { ReactorType } from '../../engine';
import { SAMPLE_IDS, type SampleId, typeOf } from '../../samples';
import { type Language, LANGUAGES, type Text } from '../../text';
import { Segments } from './Button';
import { HelpButton, type HelpHandle } from './HelpButton';

const TYPES = Object.keys(SAMPLE_IDS) as ReactorType[];
const LANGUAGE_CHOICES = (Object.keys(LANGUAGES) as Language[]).map((key) => ({ key, label: key.toUpperCase(), name: LANGUAGES[key], note: LANGUAGES[key], lang: key }));

interface HeaderProps {
  readonly text: Text;
  readonly language: Language;
  readonly onLanguage: (language: Language) => void;
  readonly sample: SampleId;
  readonly onSample: (sample: SampleId) => void;
  /** 使い方の案内を開く口 */
  readonly help: Ref<HelpHandle>;
  /** 言語の左に置くボタン */
  readonly children: ReactNode;
}

/** 題名と、実験と言語を選ぶ欄と、使い方の `?` */
export function Header({ text, language, onLanguage, sample, onSample, help, children }: HeaderProps) {
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1 max-[32rem]:gap-x-1">
      <h1 className="text-lg leading-7 font-bold whitespace-nowrap max-md:text-base max-[32rem]:text-[0.9375rem]">{text.title}</h1>
      {/* 名前が入らなければ、次の行に送る。名前を切らないため */}
      <label className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
        <span className="sr-only">{`${text.sample} `}</span>
        {/* 炉型の名前。狭い窓では、題名と言語と 1 行に収めるため、読み上げだけに残し、大きい図の説明の先頭に出す（7.8） */}
        <span className="max-md:sr-only">{text.types[typeOf(sample)].name}</span>
        <select value={sample} onChange={({ target }) => onSample(target.value as SampleId)} className="min-w-0 rounded border border-line bg-raised px-1.5 py-0.5 text-sm font-semibold text-ink max-[36rem]:px-1 max-[36rem]:text-[0.8125rem]">
          {TYPES.map((type) => (
            <optgroup key={type} label={text.types[type].group}>
              {SAMPLE_IDS[type].map((id) => (
                <option key={id} value={id}>
                  {text.samples[id]}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <div className="ml-auto flex shrink-0 items-center gap-2 max-[32rem]:gap-1">
        {children}
        <Segments label={text.language} current={language} choices={LANGUAGE_CHOICES} onChoose={onLanguage} />
        <HelpButton ref={help} language={language} />
      </div>
    </header>
  );
}
