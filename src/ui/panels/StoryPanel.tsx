import { stopText, tellStory, type Text } from '../../text';
import { clock } from '../../text/format';
import type { PlayerHandle } from '../hooks/use-player';
import { Panel } from './Panel';
import { Said } from './Said';

type StoryPanelProps = Pick<PlayerHandle, 'player' | 'teller'> & { readonly text: Text };

/** 解説（UI-05）。何を書くかは src/explain/、いつ書き換えるかは model/teller.ts が決める。 */
export function StoryPanel({ player: { plant, stop, working }, teller: { story }, text }: StoryPanelProps) {
  const { story: t } = text;
  const { headline, topics, events } = tellStory(story, text);
  // 止まったわけだけを、読み上げで知らせる。ほかまで知らせると、動いている間、読み上げが続く
  const reason = stop === null ? null : stopText(stop, text, plant);
  return (
    <Panel title={t.title} heading={headline} isStrong area="story" scrolls>
      <div className="text-[0.8125rem] leading-[1.45]">
        <div role="status">{reason === null ? null : <p className="font-semibold text-changed">{reason}</p>}</div>
        {working === null ? null : <p className="text-here">{t.working(clock(working.tick / plant.ticksPerSecond, text.time))}</p>}
        {topics.map((topic, i) => (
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
