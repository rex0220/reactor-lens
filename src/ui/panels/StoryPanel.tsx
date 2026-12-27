import { eventText, stopText, type Text } from '../../text';
import { clock } from '../../text/format';
import type { Player } from '../model/player';
import { Panel } from './Panel';

/** 解説（UI-05）。いまは、区間の時刻と、起きたことだけを出す。文は、実装の 4 で作る（5.15）。 */
export function StoryPanel({ player, text }: { readonly player: Player; readonly text: Text }) {
  const { story: t } = text;
  const { record, oldest, plant, stop, working } = player;
  const timeOf = (tick: number): string => clock(tick / plant.ticksPerSecond, text.time);
  const now = timeOf(record.state.tick);
  const heading = record.cause.kind === 'section' && record.position > oldest ? t.range(timeOf(player.recordAt(record.position - 1).state.tick), now) : now;
  // 止まったわけだけを、読み上げで知らせる。ほかまで知らせると、動いている間、読み上げが続く
  const reason = stop === null ? null : stopText(stop, text);
  return (
    <Panel title={t.title} heading={heading} isStrong area="story" scrolls>
      <div className="text-[0.8125rem] leading-[1.45]">
        <div role="status">{reason === null ? null : <p className="font-semibold text-changed">{reason}</p>}</div>
        {working === null ? null : <p className="text-here">{t.working(timeOf(working.tick))}</p>}
        {record.events.map((event, i) => (
          <p key={i}>
            <span className="text-muted">{timeOf(event.tick)}</span> {eventText(event, text)}
          </p>
        ))}
      </div>
    </Panel>
  );
}
