import type { NoTenfold, Plant } from '../engine';
import type { Change, Heading, Multiples, Reached, Shift, StartupTopic, Warmth } from '../explain';
import * as f from './format';
import type { Text } from './index';
import { multipleText } from './startup';

// 起動の原子炉だけの解説の文（docs/architecture.md 8.9）。言い回しは、言語ごとの辞書（`startup.story`）が持つ。

/** 臨界に届いたことに書くこと。`times` は、「14.9 倍」のように単位まで */
export interface ReachedWords extends Pick<Reached, 'cause' | 'isBack'> {
  /** いまの反応度。負で、熱が出ているときだけ。ほかは null */
  readonly fallen: string | null;
  readonly time: string;
  readonly rod: string;
  readonly times: string;
}
/** 倍率の、途中の山か谷 */
export interface TurnWords {
  readonly isPeak: boolean;
  readonly time: string;
  readonly from: string;
  readonly turn: string;
  readonly to: string;
}
/** 前と後。書いた数字で同じなら、`from` は null */
export interface ChangeWords {
  readonly from: string | null;
  readonly to: string;
  readonly isUp: boolean;
}
/** 始めとの温度の差 */
export interface GapWords {
  readonly fuel: string;
  readonly water: string;
}
/** 温度の分だけが動いたこと。`warmed` は、温まったものと、冷えたもの。`isSlight` なら、どれも書いた桁より小さい。`gaps` は、どちらの差も 0 なら null */
export interface WarmedWords {
  readonly warmed: readonly { readonly what: 'fuel' | 'water' | 'both'; readonly isUp: boolean }[];
  readonly isSlight: boolean;
  readonly gaps: GapWords | null;
  readonly total: ChangeWords;
  readonly doppler: string;
  readonly moderator: string;
}
/** 見込みに使った点 */
export interface PointWords {
  readonly rod: string;
  readonly times: string;
}

const changeWords = ([from, to]: Change): ChangeWords => {
  const [before, after] = [f.pcm(from), f.pcm(to)];
  return { from: before === after ? null : before, to: after, isUp: to > from };
};
const gapWords = ({ fuel, water }: Warmth): GapWords | null => {
  const [one, other] = [f.signed(fuel, 1), f.signed(water, 1)];
  return [one, other].every((gap) => gap === f.signed(0, 1)) ? null : { fuel: `${one} ℃`, water: `${other} ℃` };
};
/** 向きが同じなら、1 つにまとめる */
function warmedWords([fuel, water]: Extract<Shift, { kind: 'warmed' }>['ways']): WarmedWords['warmed'] {
  if (fuel === water) return fuel === 0 ? [] : [{ what: 'both', isUp: fuel > 0 }];
  return ([['fuel', fuel], ['water', water]] as const).flatMap(([what, way]) => (way === 0 ? [] : [{ what, isUp: way > 0 }]));
}

const timesText = (value: number, text: Text): string => text.startup.times(multipleText(value, text));
function reachedText({ tick, rod, times, cause, isBack, fallen }: Reached, { ticksPerSecond }: Plant, text: Text): string {
  return text.startup.story.reached({ time: f.clock(tick / ticksPerSecond, text.time), rod: f.percent(rod, 1), times: timesText(times, text), cause, isBack, fallen: fallen === null ? null : f.pcm(fallen) });
}
function multiplesText({ from, to, move, turn }: Multiples, { ticksPerSecond }: Plant, text: Text): string {
  const { multiples: t } = text.startup.story;
  const now = timesText(to, text);
  if (from === null) return t.now(now);
  if (turn !== null) return t.turned({ isPeak: turn.kind === 'peak', time: f.clock(turn.tick / ticksPerSecond, text.time), from: timesText(from, text), turn: timesText(turn.times, text), to: now });
  return move === 0 ? t.same(now) : t.moved(timesText(from, text), now, move > 0);
}
function shiftText(shift: Shift, { startup: { story: { shift: t } }, gap }: Text): string {
  switch (shift.kind) {
    case 'same':
      return t.same(f.pcm(shift.total), shift.isCold);
    case 'rods': {
      const { total, warmth } = shift;
      return [t.rods(changeWords(total), shift.isOut), t.warmth(f.pcm(warmth) === f.pcm(0) ? null : f.pcm(warmth))].join(gap);
    }
    case 'returned':
      return t.returned(shift.isOut, f.percent(shift.rod, 1), f.pcm(shift.farthest), f.pcm(shift.total));
    case 'warmed': {
      const { total, warmth, ways, isSlight, isLoaded } = shift;
      return [t.warmed({ warmed: warmedWords(ways), isSlight, gaps: gapWords(warmth), total: changeWords(total), doppler: f.pcm(warmth.doppler), moderator: f.pcm(warmth.moderator) }), ...(isLoaded ? [t.loaded] : [])].join(gap);
    }
    case 'both':
      return [t.both(changeWords(shift.rods), changeWords(shift.warmth), changeWords(shift.total)), ...(shift.isLoaded ? [t.loaded] : [])].join(gap);
    case 'wandered':
      return t.wandered(f.pcm(shift.low), f.pcm(shift.high), f.pcm(shift.total));
  }
}
function headingText(heading: Heading, text: Text): string {
  const { heading: t } = text.startup.story;
  if (heading.kind === 'edge') return t.edge(heading.isMoving ? 'moving' : heading.way);
  const goal = timesText(heading.goal, text);
  switch (heading.kind) {
    case 'moving':
      return t.moving(goal);
    case 'settled':
      return t.settled(goal);
    case 'heat':
      return t.heat(goal, heading.isWarming, heading.isFlat);
    case 'passing':
      return t.passing(goal, heading.way);
    case 'tripping':
      return t.tripping(goal);
    case 'away':
      return t.away(goal, heading.way, heading.isToward);
  }
}
/** いまの増え方。計算できないときは、書かない */
function paceText(pace: number | NoTenfold | null, text: Text): readonly string[] {
  const { pace: t } = text.startup.story;
  if (pace === null) return [];
  return [typeof pace === 'number' ? t.time(durationText(pace, text)) : t.none[pace]];
}
const durationText = (seconds: number, { time, startup }: Text): string => f.tenfoldTime(seconds, time, startup.tenfold.under).text;

/** 起動の原子炉だけの話題 */
export function tellStartup(plant: Plant, topic: StartupTopic, text: Text): string {
  const { startup: { story: t }, gap } = text;
  switch (topic.kind) {
    case 'stopped':
      return t.stopped(f.fixed(Math.abs(topic.reactivity) * 1e5, 1));
    case 'neutrons': {
      const { reached, multiples, shift, heading } = topic;
      return [...(reached === null ? [] : [reachedText(reached, plant, text)]), multiplesText(multiples, plant, text), ...(shift === null ? [] : [shiftText(shift, text)]), headingText(heading, text)].join(gap);
    }
    case 'growth': {
      const { reached, multiples, pace, average, shift } = topic;
      const growth = average === null ? paceText(pace, text) : [t.average(durationText(average.seconds, text), timesText(average.times, text), durationText(average.seconds / Math.log10(average.times), text))];
      return [...(reached === null ? [] : [reachedText(reached, plant, text)]), multiplesText(multiples, plant, text), ...growth, ...(shift === null ? [] : [shiftText(shift, text)])].join(gap);
    }
    case 'guess': {
      const { points, rod, isWarmed } = topic;
      const words = points.map((point) => ({ rod: f.knobPercent(point.rod), times: timesText(point.goal, text) })) as [PointWords, PointWords];
      return [t.guess.points(words), rod < 0 ? t.guess.beyond : t.guess.rod(f.percent(rod, 1), isWarmed), t.guess.caution].join(gap);
    }
    case 'no-guess':
      return t.guess.none[topic.why];
    case 'warmth': {
      const { warmth, rods, total, isFlat } = topic;
      const gaps = gapWords(warmth);
      return [gaps === null ? t.warmth.small : t.warmth.gaps(gaps), isFlat ? t.warmth.flat(f.pcm(total)) : t.warmth.parts([rods, warmth.doppler, warmth.moderator].map(f.pcm) as [string, string, string], f.pcm(total))].join(gap);
    }
  }
}
