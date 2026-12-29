import type { ChangeOf, RangeEndOf, ReactorType, ReadingsOf, ScramReason } from '../engine';
import type { BwrTopic, Destination, Drive, Extreme, Happened, Leg, Mover, Pending, Story as AnyStory, Topic, XenonPart } from '../explain';
import { changeText, eventText } from './events';
import * as f from './format';
import type { Text } from './index';

// 解説の話題と数値（src/explain/）を、文にする（docs/architecture.md 5.9）。言い回しは、言語ごとの辞書が持つ。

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

/** 熱出力と反応度の動きに書くこと。反応度は、数だけ。`way` は、熱出力の動いた向き */
export interface LegWords {
  readonly way: 'up' | 'down';
  readonly power: readonly [from: string, to: string];
  readonly reactivity: readonly [from: string, to: string];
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

const megawatts = (watts: number, n = 0): string => f.fixed(watts / 1e6, n);
/** 値が、条件と同じ数字になるなら書かない */
const unless = (value: string, limit: string): string | null => (value === limit ? null : value);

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

/** 起きたこと 1 つ。`plant` の時刻で、いつかも書く */
function happenedText<T extends ReactorType>({ plant }: AnyStory<T>, { what, before, state }: Happened<T>, text: Text, isTimed: boolean): string {
  const told = what.kind === 'control' ? text.history.control(changeText<T>(plant.type, what.change, text, before)) : eventText<T>(plant.type, what, text, { plant, before, state });
  return isTimed ? text.story.at(told, f.clock(what.tick / plant.ticksPerSecond, text.time)) : told;
}

/** キセノンの量の書き方。0.01 より小さい動きは、1 桁細かく書く。3 桁では、内訳の差が見えないため */
const amountsOf = (from: number, to: number): ((value: number) => string) => (value) => f.fixed(value, digitsFor(from, to));
const digitsFor = (from: number, to: number): 3 | 4 => (Math.abs(to - from) < 0.01 ? 4 : 3);
function moverText({ part, change, from, to }: Mover, text: Text): string {
  const { story: t, reactivity, gap } = text;
  const amount = amountsOf(from, to);
  const writers: Record<Mover['part'], (value: number) => string> = {
    rods: (value) => f.percent(value, 1),
    doppler: (value) => f.celsius(value, 1),
    moderator: (value) => f.celsius(value, 1),
    xenon: amount,
    boron: (value) => `${f.concentration(value)} ppm`,
  };
  const write = writers[part];
  const main = t.mover(change > 0, reactivity.parts[part], f.reactivity(change));
  return write(from) === write(to) ? main : `${main}${gap}${t.causes[part](write(from), write(to), to > from)}`;
}
function legText({ reason, move, power, reactivity, mover }: Leg, text: Text): string {
  const { story: t, gap } = text;
  const words: LegWords = { way: move < 0 ? 'down' : 'up', power: [f.percent(power[0], 1), f.percent(power[1], 1)], reactivity: [f.pcm(reactivity[0]), f.pcm(reactivity[1])] };
  return [t.legs[reason](words), ...(mover === null ? [] : [moverText(mover, text)])].join(gap);
}
function powerText({ plant }: Story, leg: Leg, extreme: Extreme | null, half: 'before' | 'after' | null, text: Text): string {
  const { story: t, gap } = text;
  const told = legText(leg, text);
  if (extreme === null) return told;
  if (half === 'after') return t.after(told);
  return `${t.extreme[extreme.kind](f.clock(extreme.tick / plant.ticksPerSecond, text.time), f.percent(extreme.power, 1))}${gap}${t.before(told)}`;
}

function heatText({ plant }: Story, { power, share, fission, decay }: Extract<Topic, { kind: 'heat' }>, { story: { heat: t } }: Text): string {
  const [total, ofRated] = [megawatts(power), f.percent(share, 1)];
  if (decay === null) return fission === null ? t.none(total) : t.fissionOnly(total, ofRated);
  return fission === null ? t.decayOnly(megawatts(decay), f.percent(decay / plant.rated.power, 1)) : t.both(total, ofRated, megawatts(fission), megawatts(decay));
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

function calmText({ power, turbine, dump, electric, reactivity }: Readings, share: number, { story: { calm: t }, gap }: Text): string {
  const written = megawatts(dump);
  return [
    t.main(f.percent(share, 1), f.pcm(reactivity.total)),
    written === '0' ? t.balance(megawatts(power), megawatts(turbine)) : t.balanceWithDump(megawatts(power), megawatts(turbine), written),
    t.split(megawatts(electric), megawatts(turbine - electric + dump)),
  ].join(gap);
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
    case 'heat':
      return heatText(story, topic, text);
    case 'cooling':
      return coolingText(topic.drive, topic.flow, topic.destinations, topic.isFaint, text);
    case 'power':
      return powerText(story, topic.leg, topic.extreme, topic.half, text);
    case 'calm':
      return calmText(topic.readings, topic.share, text);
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
    default:
      return tellShared<'pwr'>(story, topic, text);
  }
}
/** どちらの炉型でも書く話題 */
function tellShared<T extends ReactorType>(story: AnyStory<T>, topic: Extract<Topic | BwrTopic, { kind: 'changed' | 'auto-scram' | 'standing' | 'planned' | 'guide' }>, text: Text): string {
  const { story: t, gap } = text;
  const { plant, headline } = story;
  switch (topic.kind) {
    case 'changed':
      // 操作だけの記録では、時刻は見出しにある
      return `${t.sentence((topic.changes as readonly Happened<T>[]).map((change) => happenedText(story, change, text, headline.kind === 'section')))}${topic.isIdle ? `${gap}${t.idleLoad}` : ''}`;
    case 'auto-scram':
      return topic.isOn ? t.autoScram.on : t.autoScram.off;
    case 'standing':
      return t.standing(f.percent(topic.power, 1), f.pcm(topic.reactivity));
    case 'planned': {
      const { what, before } = topic.next as Happened<T>;
      const change = ('change' in what ? what.change : {}) as ChangeOf<T>;
      return t.planned(f.clock(what.tick / plant.ticksPerSecond, text.time), changeText<T>(plant.type, change, text, before));
    }
    case 'guide':
      return t.guide(text.controls.step, text.controls.run);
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
  const { others, omitted } = story;
  return {
    headline: tellHeadline(story, text),
    topics: isBwr(story) ? story.topics.map((topic) => tellShared(story, topic, text)) : (story as Story).topics.map((topic) => tellTopic(story as Story, topic, text)),
    events: others.length === 0 ? null : text.story.events(others.map((one) => happenedText(story, one, text, true)), omitted === 0 ? null : f.fixed(omitted, 0)),
  };
}
