import type { RefObject } from 'react';
import type { SampleId } from '../../samples';
import { stopText, tellStory, type Text } from '../../text';
import { clock } from '../../text/format';
import type { PlayerHandle } from '../hooks/use-player';
import { useTop } from '../hooks/use-top';
import { type Guide, guideOf } from '../model/guide';
import type { HelpHandle } from './HelpButton';
import { Marked } from './Marked';
import { Panel } from './Panel';
import { Said } from './Said';

interface GuideProps {
  readonly guide: Guide;
  readonly text: Text;
}

/** 見どころ（UI-33）。操作の場所の 1 文は、操作をたたむ狭い窓だけに出す */
const GuideText = ({ guide: { sample, hasLater, hasFolded }, text: { guide: t, gap } }: GuideProps) => (
  <p className="mb-1" data-guide={sample}>
    <b>
      <Marked text={hasLater ? t.headLater : t.head} />
    </b>
    <Marked text={t.rows[sample]} />
    {hasFolded ? (
      <span className="md:hidden">
        {gap}
        <Marked text={t.folded} />
      </span>
    ) : null}
  </p>
);

/** 案内の、その実験の所を開くボタン（UI-34）。見出しの行に収まる高さにして、押せる広さだけを、見えない余白で広げる */
const GuideButton = ({ guide: { sample }, text: { guide: t, samples }, help }: GuideProps & { readonly help: RefObject<HelpHandle | null> }) => (
  <button
    type="button"
    aria-label={`${t.open}: ${samples[sample]}`}
    aria-haspopup="dialog"
    onClick={({ currentTarget }) => help.current?.openAt(sample, currentTarget)}
    className="relative shrink-0 rounded border border-line px-1.5 text-xs leading-4 whitespace-nowrap text-ink after:absolute after:-inset-1 hover:bg-raised"
  >
    {t.open}
  </button>
);

interface StoryPanelProps extends Pick<PlayerHandle, 'player' | 'teller'> {
  readonly sample: SampleId;
  /** 使い方の案内を開く口 */
  readonly help: RefObject<HelpHandle | null>;
  readonly text: Text;
}

/** 解説（UI-05）。何を書くかは src/explain/、いつ書き換えるかは model/teller.ts、見どころを出すかは model/guide.ts が決める。 */
export function StoryPanel({ player, teller: { story }, sample, help, text }: StoryPanelProps) {
  const { plant, stop, working } = player;
  const { story: t } = text;
  const { headline, topics, events } = tellStory(story, text);
  const guide = guideOf(player, sample);
  // 見どころは、予定の操作を前提に書いてあるので、そのすぐ後に移す。操作を変えて戻したときは、その文が無い（P135・P139）
  const planned = guide === null ? -1 : story.topics.findIndex(({ kind }) => kind === 'planned');
  const told = planned < 0 ? topics : [...topics.slice(planned, planned + 1), ...topics.filter((_, i) => i !== planned)];
  const body = useTop(`${sample} ${guide === null ? '' : 'guide'}`);
  // 止まったわけだけを、読み上げで知らせる。ほかまで知らせると、動いている間、読み上げが続く
  const reason = stop === null ? null : stopText(stop, text, plant);
  return (
    <Panel title={t.title} heading={headline} isStrong action={guide === null ? undefined : <GuideButton guide={guide} help={help} text={text} />} area="story" scrolls>
      <div ref={body} className="text-[0.8125rem] leading-[1.45]">
        <div role="status">{reason === null ? null : <p className="font-semibold text-changed">{reason}</p>}</div>
        {working === null ? null : <p className="text-here">{t.working(clock(working.tick / plant.ticksPerSecond, text.time))}</p>}
        {guide === null ? null : <GuideText guide={guide} text={text} />}
        {told.map((topic, i) => (
          <p key={i}>
            <Said text={text}>{topic}</Said>
          </p>
        ))}
        {events === null ? null : (
          <p className="text-muted">
            <Said text={text}>{events}</Said>
          </p>
        )}
      </div>
    </Panel>
  );
}
