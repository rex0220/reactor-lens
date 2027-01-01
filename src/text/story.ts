import type { RangeEndOf, ReadingsOf, ScramReason } from '../engine';
import type { Destination, Drive, Pending, Story as AnyStory, Topic, XenonPart } from '../explain';
import { tellBwr } from './bwr-story';
import { eventText } from './events';
import * as f from './format';
import type { Text } from './index';
import { tellAddition, tellRods } from './rod-story';
import { tellStartup } from './startup-story';
import { amountsOf, digitsFor, happenedText, megawatts, tellShared, unless } from './story-parts';

// 解説の話題と数値（src/explain/）を、文にする（docs/architecture.md 5.9）。言い回しは、言語ごとの辞書が持つ。沸騰水型の話題は bwr-story.ts、起動の原子炉だけの話題は startup-story.ts。

type Story = AnyStory<'pwr'>;
type Readings = ReadingsOf<'pwr'>;
type RangeEnd = RangeEndOf<'pwr'>;

export interface ToldStory {
  readonly headline: string;
  /** 段落 */
  readonly topics: readonly string[];
  /** 話題に書いていないできごと。無ければ null */
  readonly events: string | null;
}

/** 逃がし弁に書くこと。`open` と `close` は、開く圧力と閉じる圧力 */
export interface ReliefWords {
  readonly opened: number;
  readonly closed: number;
  readonly isOpen: boolean;
  readonly open: string;
  readonly close: string;
}
/** 熱の行き先に書くこと。量は MW */
export interface DestinationWords {
  readonly place: Destination['place'];
  readonly heat: string;
}
/** 区間のキセノンの動きに書くこと。`flows` は、4 つの内訳の和 */
export interface XenonWords {
  readonly isUp: boolean;
  readonly from: string;
  readonly to: string;
  /** 反応度の差の大きさ（pcm） */
  readonly change: string;
  readonly flows: Readonly<Record<XenonPart, string>>;
}
/** 温度の動きが、キセノンの動きを打ち消したことに書くこと。大きさは pcm */
export interface OffsetWords {
  readonly isXenonUp: boolean;
  readonly xenon: string;
  /** 1 つなら、同じ向きに動いたもの全部。2 つなら、逆の向き */
  readonly causes: readonly { readonly part: 'doppler' | 'moderator' | 'both'; readonly isRaising: boolean; readonly change: string }[];
  /** 書いた桁で同じなら 1 つ、違えば、いちばん低い所と高い所 */
  readonly power: readonly string[];
  readonly water: readonly [from: string, to: string];
}

function endText({ plant }: Story, reason: RangeEnd, readings: Readings, { story: { ends: t } }: Text): string {
  const { water, steam } = plant.pressurizer;
  const values: Record<RangeEnd, string> = {
    prompt: `${f.fixed(plant.kinetics.delayedFraction * 1e5, 0)} pcm`,
    boiling: f.celsius(readings.boilingPoint, 1),
    fuel: f.celsius(plant.fuelLimit, 0),
    pressure: f.pressure(readings.pressure),
    full: f.cubicMetres(water + steam - readings.pressurizerWater),
    empty: f.cubicMetres(readings.pressurizerWater),
  };
  return t[reason](values[reason]);
}

function scramText({ plant: { trips } }: Story, { reason, isScheduled, value, dropped }: Extract<Topic, { kind: 'scram' }>, { story: { scram: t }, gap }: Text): string {
  const share = (x: number): string => f.percent(x, 1);
  const conditions: Record<Exclude<ScramReason, 'manual'>, readonly [limit: number, write: (value: number) => string]> = {
    power: [trips.power, share],
    'startup-power': [trips.startupPower ?? trips.power, share],
    'high-pressure': [trips.highPressure, f.pressure],
    'low-pressure': [trips.lowPressure, f.pressure],
    'low-flow': [trips.flow, share],
  };
  const cause = (): string => {
    if (reason === 'manual') return isScheduled ? t.scheduled : t.manual;
    const [limit, write] = conditions[reason];
    return t.trips[reason](write(limit), value === null ? null : unless(write(value), write(limit)));
  };
  const written = share(dropped);
  return `${cause()}${gap}${written === share(0) ? t.falling : written === share(1) ? t.fallen : t.partly(written)}`;
}

function coolingText(drive: Drive, flow: number, destinations: readonly Destination[], isFaint: boolean, { story: { cooling: t }, gap }: Text): string {
  const words = (isPart: (heat: number) => boolean): readonly DestinationWords[] =>
    destinations.filter(({ heat }) => isPart(heat)).map(({ place, heat }) => ({ place, heat: `${megawatts(Math.abs(heat), isFaint ? 1 : 0)} MW` }));
  const [going, coming] = [words((heat) => heat > 0), words((heat) => heat < 0)];
  return [
    t.drives[drive](f.percent(flow, 1)),
    ...(going.length > 0 ? [t.going(going)] : []),
    ...(coming.length > 0 ? [t.coming(coming)] : []),
    ...(going.length + coming.length === 0 ? [t.none] : []),
  ].join(gap);
}

/** 釣り合いには、使っていない行き先を書かない。タービンが使う熱が 0 になるのは、起動の原子炉だけ（8.9） */
function calmText({ plant }: Story, { power, turbine, dump, electric, reactivity }: Readings, share: number, { story: { calm: t }, startup, gap }: Text): string {
  const { heat, share: shareText } = f.writerFor(plant);
  const isReleasing = heat(dump) !== heat(0);
  const balance = (): readonly string[] => {
    if (plant.startup !== null && heat(turbine) === heat(0)) return [startup.story.balanceByDump(heat(power), heat(dump))];
    return [isReleasing ? t.balanceWithDump(heat(power), heat(turbine), heat(dump)) : t.balance(heat(power), heat(turbine)), t.split(heat(electric), heat(turbine - electric + dump))];
  };
  return [t.main(shareText(share), f.pcm(reactivity.total)), ...balance()].join(gap);
}
function sinceText({ plant }: Story, { differences, power, reactivity, lesson }: Extract<Topic, { kind: 'since' }>, { story: { since: t }, reactivity: { parts }, gap }: Text): string {
  const all = (['rods', 'doppler', 'moderator', 'xenon', 'boron'] as const).map((part) => [parts[part], f.pcm(reactivity[part])] as const);
  // キセノンとホウ素を計算する原子炉では、内訳が 5 つになるので、動いていないものは書かない（6.9）
  const written = plant.slow === null ? all.slice(0, 3) : all.filter(([, value]) => value !== f.pcm(0));
  return [
    ...(lesson === null ? [] : [t.lessons[lesson](f.percent(power, 1))]),
    t.main(differences.map(({ key, from, to }) => [key, ...([from, to].map((value) => (key === 'power' ? f.percent(value, 1) : f.celsius(value, 1))) as [string, string])] as const)),
    ...(written.every(([, value]) => value === f.pcm(0)) ? [] : [t.parts(written)]),
  ].join(gap);
}

/** 1 時間あたりの、反応度の速さの大きさ（pcm） */
const paceText = (pace: number): string => f.fixed(Math.abs(pace) * 1e5, 1);
const magnitude = (reactivity: number): string => f.fixed(Math.abs(reactivity) * 1e5, 1);
function xenonText({ from, to, change, flows, turn }: Extract<Topic, { kind: 'xenon' }>, { story: { xenon: t }, gap }: Text): string {
  const amount = amountsOf(from, to);
  const flow = (value: number): string => f.signed(value, digitsFor(from, to));
  const { fromIodine, fromFission, absorbed, decayed } = flows;
  const words: XenonWords = {
    isUp: to > from,
    from: amount(from),
    to: amount(to),
    change: magnitude(change),
    flows: { fromIodine: flow(fromIodine), fromFission: flow(fromFission), absorbed: flow(-absorbed), decayed: flow(-decayed) },
  };
  return [t.moved(words), t.flows(words.flows), ...(turn === null ? [] : [t.turned(turn > 0, paceText(turn))])].join(gap);
}
function paceTopicText({ pace, main: { part, rate } }: Extract<Topic, { kind: 'xenon-pace' }>, { story: { xenon: t }, gap }: Text): string {
  const isGrowing = pace < 0;
  return [t.pace(!isGrowing, paceText(pace)), t.main[part](f.signed(isGrowing ? rate : -rate, 3)), t.goesOn].join(gap);
}
function offsetText({ xenon, causes, power, water }: Extract<Topic, { kind: 'offset' }>, { story: { offset: t }, gap }: Text): string {
  const [one, two] = causes;
  const isTogether = one !== undefined && two !== undefined && one.change * two.change > 0;
  const written = isTogether ? [{ part: 'both' as const, change: one.change + two.change }] : causes;
  const [low, high] = power.map((share) => f.percent(share, 1)) as [string, string];
  const words: OffsetWords = {
    isXenonUp: xenon < 0,
    xenon: magnitude(xenon),
    causes: written.map(({ part, change }) => ({ part, isRaising: change > 0, change: magnitude(change) })),
    power: low === high ? [low] : [low, high],
    water: [f.celsius(water[0], 1), f.celsius(water[1], 1)],
  };
  return [t.balance(words), t.result(words)].join(gap);
}
function rodsOutText({ plant }: Story, { reactivity, crossing }: Extract<Topic, { kind: 'rods-out' }>, text: Text): string {
  const { rodsOut: t } = text.story;
  const value = f.pcm(reactivity);
  if (crossing !== null) return `${t.crossed[crossing.isEnough ? 'enough' : 'short'](f.clock(crossing.tick / plant.ticksPerSecond, text.time))}${text.gap}${t.now(value)}`;
  return t[value === f.pcm(0) ? 'edge' : reactivity > 0 ? 'enough' : 'short'](value);
}
function backText({ isLasting, fission, from, to, raised }: Extract<Topic, { kind: 'back' }>, { story: { back: t }, reactivity: { parts }, gap }: Text): string {
  const [before, after] = [from === null ? null : f.pcm(from), f.pcm(to)];
  const heat = megawatts(fission, 1);
  // 書いた数字どうしで、0 をまたいでいるか
  const isCrossed = before !== null && !before.startsWith('+');
  const main = isLasting ? [t.lasting(megawatts(fission), before, after)] : [isCrossed ? t.crossed(before, after) : t.positive(after), heat === '0.0' ? t.faint : t.fission(heat)];
  return [...main, ...(raised.length === 0 ? [] : [t.raised(raised.map(({ part, reactivity }) => [parts[part], f.reactivity(reactivity)]))])].join(gap);
}

/** 加圧水型の話題 */
function tellTopic(story: Story, topic: Topic, text: Text): string {
  const { story: t } = text;
  const { plant } = story;
  switch (topic.kind) {
    case 'end':
      return endText(story, topic.reason, topic.readings, text);
    case 'scram':
      return scramText(story, topic, text);
    case 'relief':
      return t.relief({ ...topic, open: f.pressure(plant.pressurizer.reliefOpen), close: f.pressure(plant.pressurizer.reliefClose) });
    case 'pending':
      return t.pending(topic.what.map((what: Pending) => t.pendings[what]));
    case 'cooling':
      return coolingText(topic.drive, topic.flow, topic.destinations, topic.isFaint, text);
    case 'calm':
      return calmText(story, topic.readings, topic.share, text);
    case 'since':
      return sinceText(story, topic, text);
    case 'xenon':
      return xenonText(topic, text);
    case 'xenon-pace':
      return paceTopicText(topic, text);
    case 'offset':
      return offsetText(topic, text);
    case 'rods-out':
      return rodsOutText(story, topic, text);
    case 'back':
      return backText(topic, text);
    case 'unsettled':
      return t.unsettled[topic.rate > 0 ? 'filling' : 'emptying'](t.places[topic.place], f.fixed(Math.abs(topic.rate) / 1e6, 1));
    case 'stopped':
    case 'neutrons':
    case 'guess':
    case 'no-guess':
    case 'growth':
    case 'warmth':
      return tellStartup(plant, topic, text);
    case 'rods-auto':
    case 'rods-moved':
    case 'rods-limit':
    case 'rods-still':
    case 'rods-held':
      return tellRods(plant, topic, text);
    default:
      return tellShared<'pwr'>(story, topic, text);
  }
}
function tellHeadline({ headline, plant: { type, ticksPerSecond } }: AnyStory, text: Text): string {
  const { story: t } = text;
  const time = (tick: number): string => f.clock(tick / ticksPerSecond, text.time);
  if (headline.kind !== 'section') return t.headlines[headline.kind](time(headline.tick));
  const range = t.range(time(headline.from), time(headline.to));
  return headline.major === null ? range : t.major(eventText(type, headline.major, text), range);
}

const isBwr = (story: AnyStory): story is AnyStory<'bwr'> => story.plant.type === 'bwr';
export function tellStory(story: AnyStory, text: Text): ToldStory {
  const { others, omitted, additions } = story;
  const topics = isBwr(story) ? story.topics.map((topic) => tellBwr(story, topic, text)) : (story as Story).topics.map((topic) => tellTopic(story as Story, topic, text));
  return {
    headline: tellHeadline(story, text),
    topics: topics.map((told, i) => [told, ...additions.filter(({ at }) => at === i).map((addition) => tellAddition(addition, text))].join(text.gap)),
    events: others.length === 0 ? null : text.story.events(others.map((one) => happenedText(story, one, text, true)), omitted === 0 ? null : f.fixed(omitted, 0)),
  };
}
