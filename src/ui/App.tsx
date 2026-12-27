import { useState } from 'react';
import { parsePlant, type Plant } from '../engine';
import { type SampleId, SAMPLES } from '../samples';
import { FIRST_LOOK, type Look } from '../share/look';
import { TEXTS } from '../text';
import { useLanguage } from './hooks/use-language';
import { usePlayer } from './hooks/use-player';
import { createPlayer } from './model/player';
import { ControlPanel } from './panels/ControlPanel';
import { FigurePanel, MiniFigures } from './panels/Figures';
import { Header } from './panels/Header';
import { MetersPanel } from './panels/MetersPanel';
import { Panel } from './panels/Panel';
import { StoryPanel } from './panels/StoryPanel';

const FIRST: SampleId = 'steady-1';
function plantOf(sample: SampleId): Plant {
  const result = parsePlant(SAMPLES[sample]);
  if (!result.ok) throw new Error(`実験 ${sample} を読めません`); // 見本のテストで、起きないことを確かめてある
  return result.plant;
}

/** 画面の全体（docs/architecture.md 5.6）。並びは layout.css が決める。 */
export function App() {
  const [language, setLanguage] = useLanguage();
  const text = TEXTS[language];
  const [sample, setSample] = useState<SampleId>(FIRST);
  const [look, setLook] = useState<Look>(FIRST_LOOK);
  const handle = usePlayer(() => createPlayer(plantOf(FIRST)));
  const { player } = handle;
  const choose = (next: SampleId): void => {
    setSample(next);
    handle.open(createPlayer(plantOf(next)));
  };
  const see = (changes: Partial<Look>): void => setLook((now) => ({ ...now, ...changes }));
  return (
    <div className="page">
      <Header text={text} language={language} onLanguage={setLanguage} sample={sample} onSample={choose} />
      <ControlPanel {...handle} text={text} />
      <main className="screen">
        <div className="lead">
          <StoryPanel player={player} text={text} />
          <FigurePanel handle={handle} look={look} onLook={see} text={text} />
        </div>
        <section aria-label={text.changes.title} className="changes text-[0.8125rem] leading-6 text-muted">
          {text.changes.title}: <span className="text-faint">{text.pending}</span>
        </section>
        <MiniFigures handle={handle} look={look} text={text} />
        <MetersPanel player={player} text={text} />
        <Panel title={text.values.title} area="values" scrolls>
          <p className="text-[0.8125rem] text-faint">{text.pending}</p>
        </Panel>
      </main>
    </div>
  );
}
