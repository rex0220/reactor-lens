import { useRef } from 'react';
import { TEXTS } from '../text';
import { useExperiment } from './hooks/use-experiment';
import { useLanguage } from './hooks/use-language';
import { ChangesPanel } from './panels/ChangesPanel';
import { ControlPanel } from './panels/ControlPanel';
import { CopyButton } from './panels/CopyButton';
import { FigurePanel, MiniFigures } from './panels/Figures';
import { Header } from './panels/Header';
import type { HelpHandle } from './panels/HelpButton';
import { MetersPanel } from './panels/MetersPanel';
import { NoticeBar } from './panels/NoticeBar';
import { StoryPanel } from './panels/StoryPanel';
import { ValuesPanel } from './panels/ValuesPanel';

/** 画面の全体（docs/architecture.md 5.6）。並びは layout.css が決める。 */
export function App() {
  const [language, setLanguage] = useLanguage();
  const text = TEXTS[language];
  const [handle, experiment] = useExperiment();
  const { player, teller } = handle;
  const { sample, look, see, notice, copy } = experiment;
  const copyButton = useRef<HTMLButtonElement>(null);
  const help = useRef<HelpHandle>(null);
  /** 知らせを閉じる。閉じるボタンが消えても、キーボードの位置を失わないように、コピーのボタンへ移す */
  const closeNotice = (): void => {
    copyButton.current?.focus();
    experiment.closeNotice();
  };
  return (
    <div className={['page', ...(player.plant.slow === null ? [] : ['slow']), ...(player.plant.rodControl === null ? [] : ['auto'])].join(' ')}>
      <Header text={text} language={language} onLanguage={setLanguage} sample={sample} onSample={experiment.choose} help={help}>
        <CopyButton ref={copyButton} copy={copy} isLocked={player.working !== null} text={text} />
      </Header>
      <NoticeBar notice={notice} onClose={closeNotice} text={text} />
      <ControlPanel {...handle} text={text} />
      <main className="screen">
        <div className="lead">
          <StoryPanel player={player} teller={teller} sample={sample} help={help} text={text} />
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
