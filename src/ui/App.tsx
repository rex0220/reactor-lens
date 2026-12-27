import { useState } from 'react';
import { FIRST_LOOK, type Look } from '../share/look';
import { TEXTS } from '../text';
import { useExperiment } from './hooks/use-experiment';
import { useLanguage } from './hooks/use-language';
import { ChangesPanel } from './panels/ChangesPanel';
import { ControlPanel } from './panels/ControlPanel';
import { FigurePanel, MiniFigures } from './panels/Figures';
import { Header } from './panels/Header';
import { MetersPanel } from './panels/MetersPanel';
import { StoryPanel } from './panels/StoryPanel';
import { ValuesPanel } from './panels/ValuesPanel';

/** 画面の全体（docs/architecture.md 5.6）。並びは layout.css が決める。 */
export function App() {
  const [language, setLanguage] = useLanguage();
  const text = TEXTS[language];
  const [look, setLook] = useState<Look>(FIRST_LOOK);
  const [handle, experiment] = useExperiment();
  const { player, teller } = handle;
  const see = (changes: Partial<Look>): void => setLook((now) => ({ ...now, ...changes }));
  return (
    <div className="page">
      <Header text={text} language={language} onLanguage={setLanguage} sample={experiment.sample} onSample={experiment.choose} />
      <ControlPanel {...handle} text={text} />
      <main className="screen">
        <div className="lead">
          <StoryPanel player={player} teller={teller} text={text} />
          <FigurePanel handle={handle} look={look} onLook={see} text={text} />
        </div>
        <ChangesPanel {...handle} rebuild={experiment.rebuild} text={text} />
        <MiniFigures handle={handle} look={look} text={text} />
        <MetersPanel player={player} text={text} />
        <ValuesPanel handle={handle} experiment={experiment} tab={look.tab} onTab={(tab) => see({ tab })} text={text} />
      </main>
    </div>
  );
}
